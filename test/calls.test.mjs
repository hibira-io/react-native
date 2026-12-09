import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createChatClient } from '../chat.js';
import { joinCall, onCallEvents } from '../calls.js';

const tok = (claims) => 'h.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.s';

function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ key: `${init.method ?? 'GET'} ${String(url).replace(/^https?:\/\/[^/]+\/apps\/a1\/chat\/me/, '')}`, body });
    const r = routes[calls.at(-1).key];
    const [status, data] = typeof r === 'function' ? r(body) : r ?? [404, { error: 'nope ' + calls.at(-1).key }];
    return { ok: status < 300, status, json: async () => data };
  };
  fn.calls = calls;
  return fn;
}

class FakeTrack {
  constructor(kind) {
    this.kind = kind;
    this.enabled = true;
    this.stopped = false;
  }
  stop() {
    this.stopped = true;
  }
}
class FakeStream {
  constructor(tracks = []) {
    this.tracks = tracks;
  }
  getTracks() {
    return this.tracks;
  }
  getAudioTracks() {
    return this.tracks.filter((t) => t.kind === 'audio');
  }
  getVideoTracks() {
    return this.tracks.filter((t) => t.kind === 'video');
  }
  addTrack(t) {
    this.tracks.push(t);
  }
  removeTrack(t) {
    this.tracks = this.tracks.filter((x) => x !== t);
  }
}
class FakePC {
  static last;
  constructor(cfg) {
    this.cfg = cfg;
    this.transceivers = [];
    this.remote = [];
    this.closed = false;
    FakePC.last = this;
  }
  addTransceiver(track) {
    const tr = { mid: String(this.transceivers.length), track, stop() {} };
    this.transceivers.push(tr);
    return tr;
  }
  getTransceivers() {
    return this.transceivers;
  }
  async createOffer() {
    return { type: 'offer', sdp: 'local-offer' };
  }
  async createAnswer() {
    return { type: 'answer', sdp: 'local-answer' };
  }
  async setLocalDescription(d) {
    this.localDescription = d;
  }
  async setRemoteDescription(d) {
    this.remote.push(d);
    if (d.type === 'offer') {
      // The SFU's offer brings the subscribed tracks.
      for (const mid of ['5', '6']) this.ontrack?.({ transceiver: { mid }, track: new FakeTrack(mid === '5' ? 'audio' : 'video') });
    }
  }
  close() {
    this.closed = true;
  }
}

test('joinCall publishes, subscribes to the others by user ID, and leaves', async () => {
  const call = (participants) => ({ id: 'call_1', conversation_id: 'ab', video: true, participants });
  const bob = { user_id: 'bob', tracks: [{ name: 'mic', kind: 'audio' }, { name: 'cam', kind: 'video' }] };
  const f = fakeFetch({
    'POST /conversations/ab/calls/call_1/join': [200, { call: call([bob]), ice_servers: [{ urls: ['turn:x'] }], heartbeat_seconds: 20, video: true }],
    'POST /conversations/ab/calls/call_1/tracks': (b) =>
      b.tracks[0].location === 'local'
        ? [200, { session_description: { type: 'answer', sdp: 'sfu-answer' }, tracks: b.tracks.map((t) => ({ mid: t.mid, name: t.name })) }]
        : [200, { requires_immediate_renegotiation: true, session_description: { type: 'offer', sdp: 'sfu-offer' }, tracks: [
            { mid: '5', name: 'mic', publisher: 'bob' }, { mid: '6', name: 'cam', publisher: 'bob' }] }],
    'PUT /conversations/ab/calls/call_1/renegotiate': [200, {}],
    'PUT /conversations/ab/calls/call_1/state': [200, { call: call([bob]) }],
    'POST /conversations/ab/calls/call_1/tracks/close': [200, {}],
    'POST /conversations/ab/calls/call_1/leave': [200, {}],
  });
  const client = createChatClient({ appId: 'a1', token: tok({ sub: 'ann' }), fetch: f });
  const handlers = {};
  const pusher = { user: { bind: (e, fn) => (handlers[e] = fn), unbind: (e) => delete handlers[e] } };
  const mine = new FakeStream([new FakeTrack('audio'), new FakeTrack('video')]);
  const s = await joinCall(client, 'ab', 'call_1', { pusher, rtc: { RTCPeerConnection: FakePC, MediaStream: FakeStream }, stream: mine });

  assert.deepEqual(FakePC.last.cfg.iceServers, [{ urls: ['turn:x'] }]);
  const publish = f.calls.find((c) => c.key.endsWith('/tracks') && c.body.tracks[0].location === 'local');
  assert.deepEqual(publish.body.tracks, [
    { location: 'local', mid: '0', name: 'mic', kind: 'audio' },
    { location: 'local', mid: '1', name: 'cam', kind: 'video' },
  ]);
  assert.equal(publish.body.session_description.type, 'offer');
  const sub = f.calls.find((c) => c.key.endsWith('/tracks') && c.body.tracks[0].location === 'remote');
  assert.deepEqual(sub.body.tracks.map((t) => t.publisher + '/' + t.name), ['bob/mic', 'bob/cam']);
  assert.deepEqual(f.calls.find((c) => c.key.endsWith('/renegotiate')).body, { session_description: { type: 'answer', sdp: 'local-answer' } });
  assert.equal(s.remoteStreams.get('bob').getTracks().length, 2);

  await s.setMuted(true);
  assert.equal(mine.getAudioTracks()[0].enabled, false);
  assert.deepEqual(f.calls.at(-1).body, { audio_muted: true });

  // Bob leaves: his tracks are closed and his stream goes.
  handlers['chat.call']({ action: 'left', call: call([]) });
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(f.calls.some((c) => c.key.endsWith('/tracks/close') && c.body.mids.join() === '5,6'));
  assert.equal(s.remoteStreams.has('bob'), false);

  await s.leave();
  assert.ok(s.ended && FakePC.last.closed && handlers['chat.call'] === undefined);
  assert.equal(f.calls.at(-1).key, 'POST /conversations/ab/calls/call_1/leave');
});

test('onCallEvents is a no-op without a signed-in client', () => {
  assert.equal(typeof onCallEvents(null, () => {}), 'function');
});

test('useIncomingCall rings for calls others start and stops when answered', async () => {
  const React = await import('react');
  const { default: TestRenderer } = await import('react-test-renderer');
  const { useIncomingCall } = await import('../calls.js');
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const handlers = [];
  const pusher = { user: { bind: (e, fn) => handlers.push(fn), unbind: () => {} } };
  const out = {};
  function Probe() {
    out.value = useIncomingCall(pusher, 'bob');
    return null;
  }
  await React.act(async () => {
    TestRenderer.create(React.createElement(Probe));
  });
  const fire = (d) => React.act(async () => handlers.forEach((fn) => fn(d)));
  const c = { id: 'c1', started_by: 'ann', participants: [{ user_id: 'ann', tracks: [] }] };
  await fire({ action: 'started', call: c });
  assert.equal(out.value?.id, 'c1');
  await fire({ action: 'joined', call: { ...c, participants: [...c.participants, { user_id: 'bob', tracks: [] }] } });
  assert.equal(out.value, null);
  await fire({ action: 'started', call: { id: 'c2', started_by: 'bob', participants: [] } });
  assert.equal(out.value, null);
});
