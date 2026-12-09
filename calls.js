// Voice and video calls in a Hibira Chat API conversation, on React Native
// with react-native-webrtc (pass its exports as rtc, or call its
// registerGlobals() once). The Chat API keeps who is in the call and relays
// every request to the media servers; this module does the WebRTC side: one
// RTCPeerConnection per participant, the microphone and camera published as
// tracks, and the other participants' tracks subscribed by user ID as they
// come and go.
//
//   import * as rtc from 'react-native-webrtc';
//   const call = await joinCall(client, 'trip-1', callId, { pusher, video: true, rtc });
//   const { participants, remoteStreams } = useCall(call);
//   <RTCView streamURL={remoteStreams.get(userId)?.toURL()} />
//
// Members hear about calls with the chat.call event on their user channel
// (onCallEvents / useIncomingCall); start one with startCall(client, id).

import { useEffect, useState } from 'react';

/** The chat.call event's actions. */
export const CALL_ACTIONS = Object.freeze(['started', 'joined', 'left', 'declined', 'tracks', 'state', 'ended']);

/**
 * Binds chat.call on a signed-in pusher-js client; returns unbind.
 * @param {any} pusher
 * @param {(data: any) => void} handler
 */
export function onCallEvents(pusher, handler) {
  const user = pusher?.user;
  if (!user?.bind) return () => {};
  user.bind('chat.call', handler);
  return () => user.unbind?.('chat.call', handler);
}

/**
 * Joins a call (the user must be a member of the conversation) and
 * publishes the microphone and, with video, the camera.
 *
 * options:
 *   pusher     a signed-in pusher-js client: the call follows chat.call
 *              events (without it, it reads the call on each heartbeat)
 *   video      publish the camera (default: the call's own video setting)
 *   audio      publish the microphone (default true)
 *   stream     a MediaStream to publish instead of asking for one
 *   rtc        react-native-webrtc's exports ({ RTCPeerConnection,
 *              mediaDevices, MediaStream }); default: the globals
 * @param {any} client  createChatClient()
 * @param {string} conversationId
 * @param {string} callId
 * @param {{ pusher?: any, video?: boolean, audio?: boolean, stream?: any, rtc?: any }} [options]
 */
export async function joinCall(client, conversationId, callId, options = {}) {
  const RTC = options.rtc?.RTCPeerConnection ?? globalThis.RTCPeerConnection;
  const devices = options.rtc?.mediaDevices ?? globalThis.navigator?.mediaDevices;
  if (!RTC) throw new Error('joinCall: WebRTC is not available here (pass rtc from react-native-webrtc)');
  const me = client.user();
  const joined = await client.joinCall(conversationId, callId);
  let call = joined.call;
  const wantVideo = (options.video ?? call.video) && joined.video !== false;
  const pc = new RTC({ iceServers: joined.ice_servers ?? [], bundlePolicy: 'max-bundle' });
  const listeners = new Set();
  const remoteStreams = new Map(); // user ID → MediaStream
  const subscribed = new Map(); // `${user}/${track}` → mid
  const byMid = new Map(); // mid → { user, name }
  const local = []; // { name, kind, mid, track }
  let closed = false;
  let audioMuted = false;
  let videoMuted = !wantVideo;
  const emit = () => listeners.forEach((fn) => fn(session));

  // Every negotiation runs after the last one: the media server takes one
  // change at a time per connection.
  let queue = Promise.resolve();
  const serial = (fn) => (queue = queue.then(fn, fn));

  const MediaStreamCtor = options.rtc?.MediaStream ?? globalThis.MediaStream;
  pc.ontrack = (ev) => {
    const mid = ev.transceiver?.mid;
    const who = byMid.get(mid);
    if (!who) return;
    let s = remoteStreams.get(who.user);
    if (!s) {
      s = MediaStreamCtor ? new MediaStreamCtor() : ev.streams?.[0];
      remoteStreams.set(who.user, s);
    }
    if (s && !s.getTracks?.().includes(ev.track)) s.addTrack?.(ev.track);
    emit();
  };

  let localStream = options.stream;
  if (!localStream && (options.audio !== false || wantVideo)) {
    if (!devices?.getUserMedia) throw new Error('joinCall: no camera or microphone access here');
    localStream = await devices.getUserMedia({ audio: options.audio !== false, video: wantVideo });
  }

  async function publish() {
    const tracks = localStream?.getTracks?.() ?? [];
    if (!tracks.length) return;
    const added = tracks.map((track) => ({ track, tr: pc.addTransceiver(track, { direction: 'sendonly' }) }));
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const count = { audio: 0, video: 0 };
    const out = added.map(({ track, tr }) => {
      const kind = track.kind === 'audio' ? 'audio' : 'video';
      const n = count[kind]++;
      return { location: 'local', mid: tr.mid, name: (kind === 'audio' ? 'mic' : 'cam') + (n ? n + 1 : ''), kind };
    });
    const res = await client.callTracks(conversationId, callId, { session_description: { type: 'offer', sdp: pc.localDescription.sdp }, tracks: out });
    await pc.setRemoteDescription(res.session_description);
    out.forEach((t, i) => local.push({ ...t, track: added[i].track }));
  }

  async function subscribe() {
    const want = [];
    for (const p of call?.participants ?? []) {
      if (p.user_id === me) continue;
      for (const t of p.tracks ?? []) {
        if (!subscribed.has(`${p.user_id}/${t.name}`)) want.push({ location: 'remote', publisher: p.user_id, name: t.name });
      }
    }
    if (!want.length) return;
    const res = await client.callTracks(conversationId, callId, { tracks: want });
    for (const t of res.tracks ?? []) {
      if (t.error_code || !t.mid) continue;
      subscribed.set(`${t.publisher}/${t.name}`, t.mid);
      byMid.set(t.mid, { user: t.publisher, name: t.name });
    }
    if (res.requires_immediate_renegotiation && res.session_description) {
      await pc.setRemoteDescription(res.session_description);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await client.renegotiate(conversationId, callId, { type: 'answer', sdp: pc.localDescription.sdp });
    }
  }

  async function dropGone() {
    const present = new Map((call?.participants ?? []).map((p) => [p.user_id, new Set((p.tracks ?? []).map((t) => t.name))]));
    const mids = [];
    for (const [key, mid] of subscribed) {
      const [user, name] = key.split('/');
      if (!present.get(user)?.has(name)) {
        mids.push(mid);
        subscribed.delete(key);
        byMid.delete(mid);
        const s = remoteStreams.get(user);
        if (!present.has(user)) remoteStreams.delete(user);
        else s?.getTracks?.().forEach((tr) => tr.readyState === 'ended' && s.removeTrack?.(tr));
      }
    }
    if (!mids.length) return;
    for (const tr of pc.getTransceivers?.() ?? []) if (mids.includes(tr.mid)) tr.stop?.();
    await client.closeCallTracks(conversationId, callId, { mids, force: true }).catch(() => {});
  }

  const sync = () =>
    serial(async () => {
      if (closed) return;
      await dropGone();
      await subscribe();
      emit();
    });

  function update(next) {
    if (!next || next.id !== callId) return;
    call = next;
    sync();
  }

  const unbind = onCallEvents(options.pusher, (data) => {
    if (data?.call?.id !== callId) return;
    if (data.action === 'ended') return end(data.call);
    update(data.call);
  });

  const beat = setInterval(
    () => {
      client
        .callHeartbeat(conversationId, callId)
        .then((d) => !options.pusher && update(d.call))
        .catch((e) => {
          if (e?.status === 404 || e?.status === 409) end(null);
        });
    },
    Math.max(5, joined.heartbeat_seconds ?? 20) * 1000,
  );

  function end(finalCall) {
    if (closed) return;
    closed = true;
    clearInterval(beat);
    unbind();
    if (finalCall) call = finalCall;
    local.forEach((l) => l.track?.stop?.());
    if (!options.stream) localStream?.getTracks?.().forEach((t) => t.stop?.());
    pc.close();
    emit();
  }

  const session = {
    callId,
    conversationId,
    /** The call as last heard (participants, their tracks and mute state). */
    get call() {
      return call;
    },
    /** True once the call ended or this user left. */
    get ended() {
      return closed;
    },
    get localStream() {
      return localStream;
    },
    /** The other participants' audio and video, by user ID. */
    remoteStreams,
    get audioMuted() {
      return audioMuted;
    },
    get videoMuted() {
      return videoMuted;
    },
    participants: () => call?.participants ?? [],
    /** Calls fn on every change; returns a function that stops. */
    on(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async setMuted(muted) {
      audioMuted = !!muted;
      localStream?.getAudioTracks?.().forEach((t) => (t.enabled = !audioMuted));
      emit();
      const d = await client.callState(conversationId, callId, { audio_muted: audioMuted });
      update(d.call);
    },
    async setCamera(on) {
      videoMuted = !on;
      localStream?.getVideoTracks?.().forEach((t) => (t.enabled = !videoMuted));
      emit();
      const d = await client.callState(conversationId, callId, { video_muted: videoMuted });
      update(d.call);
    },
    /** Leaves the call (it ends when fewer than two are left). */
    async leave() {
      if (closed) return;
      end(null);
      await client.leaveCall(conversationId, callId).catch(() => {});
    },
  };

  try {
    await serial(publish);
    await sync();
  } catch (e) {
    await session.leave();
    throw e;
  }
  return session;
}

/**
 * Starts a call in a conversation, or returns the one in progress, and
 * joins it.
 * @param {any} client
 * @param {string} conversationId
 * @param {{ pusher?: any, video?: boolean, audio?: boolean, stream?: any, rtc?: any, metadata?: object }} [options]
 */
export async function startCall(client, conversationId, options = {}) {
  const { call } = await client.startCall(conversationId, { video: !!options.video, metadata: options.metadata });
  return joinCall(client, conversationId, call.id, options);
}

/**
 * Re-renders on every change of a call session (from joinCall/startCall);
 * returns its participants, streams and mute state.
 * @param {any} session
 */
export function useCall(session) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!session) return undefined;
    setTick((n) => n + 1);
    return session.on(() => setTick((n) => n + 1));
  }, [session]);
  return {
    call: session?.call ?? null,
    participants: session?.participants() ?? [],
    localStream: session?.localStream ?? null,
    remoteStreams: session?.remoteStreams ?? new Map(),
    audioMuted: !!session?.audioMuted,
    videoMuted: !!session?.videoMuted,
    ended: session ? session.ended : true,
  };
}

/**
 * The call ringing for this user right now (started by someone else and
 * not yet joined, declined or ended), from chat.call events on a signed-in
 * pusher-js client; null when there is none.
 * @param {any} pusher
 * @param {string} userId
 */
export function useIncomingCall(pusher, userId) {
  const [ringing, setRinging] = useState(null);
  useEffect(() => {
    if (!pusher || !userId) return undefined;
    return onCallEvents(pusher, (data) => {
      const c = data?.call;
      if (!c) return;
      setRinging((cur) => {
        if (data.action === 'started' && c.started_by !== userId) return c;
        if (cur?.id !== c.id) return cur;
        if (data.action === 'ended') return null;
        const inCall = (c.participants ?? []).some((p) => p.user_id === userId);
        if (inCall || (c.declined ?? []).includes(userId)) return null;
        return c;
      });
    });
  }, [pusher, userId]);
  return ringing;
}
