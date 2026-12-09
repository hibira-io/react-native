import { test } from 'node:test';
import assert from 'node:assert/strict';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createWaitingRoom, waitingRoomHeaders } from '../waiting-room.js';

class NoWS {
  constructor() {
    throw new Error('offline');
  }
}

const status = (admitted, extra = {}) => ({ room: 'drop', state: 'open', admitted, issued: 10, waiting: 10 - admitted, admit_per_minute: 60, channel: 'cache-waitroom-drop', at: Date.now(), ...extra });

function server(routes) {
  const calls = [];
  const f = async (url, init = {}) => {
    const path = new URL(url).pathname.replace('/waitroom/k1/drop', '') || '/';
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ path, body });
    const [code, j] = routes(path, body, calls);
    return { ok: code < 400, status: code, json: async () => j };
  };
  f.calls = calls;
  return f;
}

const until = (store, pred) =>
  new Promise((resolve) => {
    if (pred(store.getState())) return resolve(store.getState());
    const off = store.subscribe((s) => {
      if (pred(s)) {
        off();
        resolve(s);
      }
    });
  });

test('queues, then takes the pass when the line reaches the app', async () => {
  let admitted = 2;
  const f = server((path) => {
    if (path === '/join') return [201, { ...status(admitted), ticket: 'T1', number: 5 }];
    if (path === '/pass') return admitted >= 5 ? [200, { pass: 'P1', number: 5, expires_at: 'x' }] : [409, { error: 'not_yet', number: 5, status: status(admitted) }];
    return [200, status(admitted)];
  });
  const store = createWaitingRoom({ key: 'k1', room: 'drop', fetch: f, WebSocket: NoWS, storage: AsyncStorage });
  const waiting = await until(store, (s) => s.phase === 'waiting');
  assert.equal(waiting.position, 3);
  assert.equal(waiting.ahead, 2);
  assert.equal(JSON.parse(AsyncStorage.items.get('hibira-waitroom:k1:drop')).ticket, 'T1');
  admitted = 5;
  const turn = await until(store, (s) => s.phase === 'turn');
  assert.equal(turn.pass, 'P1');
  assert.deepEqual(waitingRoomHeaders('drop', turn.pass), { Cookie: 'hibira_wr_drop=P1' });
  assert.equal(AsyncStorage.items.has('hibira-waitroom:k1:drop'), false);
  store.leave();
});

test('a skip code goes straight to the pass; a saved ticket is sent instead of the code', async () => {
  await AsyncStorage.removeItem('hibira-waitroom:k1:drop');
  const f = server((path) => {
    if (path === '/join') return [201, { ...status(0), ticket: 'VIP', number: 0, priority: true }];
    if (path === '/pass') return [200, { pass: 'PV', number: 0, expires_at: 'x' }];
    return [200, status(0)];
  });
  const store = createWaitingRoom({ key: 'k1', room: 'drop', code: 'PRESS2026', fetch: f, WebSocket: NoWS });
  const s = await until(store, (x) => x.phase === 'turn');
  assert.equal(s.priority, true);
  assert.equal(s.pass, 'PV');
  assert.deepEqual(f.calls[0].body, { code: 'PRESS2026' });

  await AsyncStorage.setItem('hibira-waitroom:k1:drop', JSON.stringify({ ticket: 'OLD' }));
  const g = server((path) => (path === '/join' ? [200, { ...status(0), ticket: 'OLD', number: 0, priority: true }] : [200, { pass: 'P', expires_at: 'x' }]));
  const again = createWaitingRoom({ key: 'k1', room: 'drop', code: 'PRESS2026', fetch: g, WebSocket: NoWS, storage: AsyncStorage });
  await until(again, (x) => x.phase === 'turn');
  assert.deepEqual(g.calls[0].body, { ticket: 'OLD' });
});

test('an invite-only room without a valid code reports the error code', async () => {
  const f = server(() => [403, { error: 'code_required', message: 'needs a code' }]);
  const store = createWaitingRoom({ key: 'k1', room: 'drop', fetch: f, WebSocket: NoWS });
  const s = await until(store, (x) => x.phase === 'error');
  assert.equal(s.error.code, 'code_required');
  assert.equal(s.error.status, 403);
});

test('a closed room ends the wait', async () => {
  const f = server((path) => (path === '/join' ? [409, { error: 'closed', status: status(0, { state: 'closed' }) }] : [200, status(0)]));
  const store = createWaitingRoom({ key: 'k1', room: 'drop', fetch: f, WebSocket: NoWS });
  assert.equal((await until(store, (x) => x.phase === 'closed')).status.state, 'closed');
});
