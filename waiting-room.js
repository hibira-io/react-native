// Hibira waiting rooms for React Native and Expo: queue inside the app
// before calling an API that a waiting room protects (a ticket drop, a
// launch), then send the pass with your requests. The queue page, its rate
// and its access codes are the room's (hibira.io/guides/waiting-room); the
// pass is the same one the web gates check, so every Hibira waiting room
// middleware and edge template lets the app through.

import { useEffect, useMemo, useState } from 'react';
import { SDK_VERSION } from './version.js';

export const DEFAULT_WAITING_ROOM_HOST = 'https://ws.hibira.io';
// Queued visitors' sockets go through the edge router, like the hosted page.
const DEFAULT_EDGE_HOST = 'https://ws-edge.hibira.io';
const STATUS_EVENT = 'hibira:waitroom-status';

/** The cookie a waiting room gate reads the pass from. */
export const passCookieName = (room) => 'hibira_wr_' + room;

/** Headers that carry the pass to an API behind a waiting room gate. */
export function waitingRoomHeaders(room, pass) {
  return pass ? { Cookie: passCookieName(room) + '=' + pass } : {};
}

/** A join or pass the waiting room refused, with its code (code_required, bad_code, user_required, ...). */
export class WaitingRoomError extends Error {
  constructor(code, message, status = 0) {
    super(message || code);
    this.name = 'WaitingRoomError';
    this.code = code;
    this.status = status;
  }
}

/**
 * Joins a room and follows the line. The ticket is kept in `storage`
 * (AsyncStorage or anything with async getItem/setItem/removeItem), so the
 * app keeps its place after a restart. Returns a store:
 * subscribe(fn), getState(), leave().
 *
 * State: { phase: 'joining' | 'waiting' | 'draw' | 'turn' | 'closed' | 'error',
 *   number, position, ahead, etaMinutes, pass, expiresAt, priority,
 *   codeError, error, status }.
 */
export function createWaitingRoom({
  key,
  room,
  host = DEFAULT_WAITING_ROOM_HOST,
  wsHost = host === DEFAULT_WAITING_ROOM_HOST ? DEFAULT_EDGE_HOST : host,
  code,
  user,
  storage = null,
  fetch: f = globalThis.fetch?.bind(globalThis),
  WebSocket: WS = globalThis.WebSocket,
} = {}) {
  if (!key || !room) throw new Error('createWaitingRoom: key and room are required');
  const base = host.replace(/\/$/, '') + '/waitroom/' + encodeURIComponent(key) + '/' + encodeURIComponent(room);
  const storeKey = 'hibira-waitroom:' + key + ':' + room;
  const listeners = new Set();
  const timers = new Set();
  let state = { phase: 'joining', number: 0, position: 0, ahead: 0, etaMinutes: null, pass: null, expiresAt: null, priority: false, codeError: null, error: null, status: null };
  let ticket = null;
  let stopped = false;
  let turn = false;
  let ws = null;
  let live = false;
  let last = 0;
  let backoff = 1000;
  let redraw = false;

  const set = (patch) => {
    state = { ...state, ...patch };
    for (const fn of listeners) fn(state);
  };
  const later = (fn, ms) => {
    const t = setTimeout(() => {
      timers.delete(t);
      if (!stopped) fn();
    }, ms);
    timers.add(t);
  };
  const retry = (fn) => {
    later(fn, backoff + Math.random() * backoff);
    backoff = Math.min(backoff * 2, 30000);
  };
  const save = () => storage?.setItem(storeKey, JSON.stringify({ ticket })).catch?.(() => {});
  const forget = () => {
    ticket = null;
    storage?.removeItem(storeKey)?.catch?.(() => {});
  };
  const post = async (path, body) => {
    const r = await f(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    let j = {};
    try {
      j = await r.json();
    } catch {
      // empty answer
    }
    return { status: r.status, j };
  };

  function update(s) {
    if (!s || typeof s.admitted !== 'number' || stopped || turn) return;
    if (state.status && s.at && state.status.at && s.at < state.status.at) return;
    last = Date.now();
    const number = state.number;
    if (s.state === 'closed' && (!number || number > s.admitted)) {
      set({ phase: 'closed', status: s });
      return stop();
    }
    if (!number) return set({ status: s });
    if (state.phase === 'draw') {
      const started = !(s.starts_at && Date.parse(s.starts_at) > Date.now());
      if (started && !redraw) {
        redraw = true;
        later(() => {
          redraw = false;
          join();
        }, 500 + Math.random() * 8000);
      }
      return set({ status: s });
    }
    if (number <= s.admitted) {
      set({ status: s });
      return takeTurn();
    }
    const position = number - s.admitted;
    const moving = s.state === 'open' && s.admit_per_minute > 0 && !(s.starts_at && Date.parse(s.starts_at) > Date.now());
    set({ phase: 'waiting', position, ahead: position - 1, etaMinutes: moving ? position / s.admit_per_minute : null, status: s });
  }

  async function join() {
    try {
      const body = {};
      if (ticket) body.ticket = ticket;
      else if (code) body.code = code;
      if (user) body.user = user;
      const res = await post('/join', body);
      if (stopped) return;
      if (res.status === 200 || res.status === 201) {
        ticket = res.j.ticket;
        backoff = 1000;
        save();
        const patch = { number: res.j.number, priority: !!res.j.priority, phase: res.j.draw_pending ? 'draw' : state.phase };
        if (res.j.code_error) patch.codeError = res.j.code_error;
        set(patch);
        if (res.j.priority) return takeTurn();
        update(res.j);
      } else if (res.status === 409 && res.j.status) {
        update(res.j.status);
      } else if (res.status === 401 || res.status === 403 || res.status === 404) {
        set({ phase: 'error', error: new WaitingRoomError(res.j.error || 'not_found', res.j.message, res.status) });
        stop();
      } else {
        throw new Error('join failed: ' + res.status);
      }
    } catch {
      retry(join);
    }
  }

  async function takeTurn() {
    if (turn) return;
    turn = true;
    try {
      const res = await post('/pass', { ticket });
      if (res.status === 200 && res.j.pass) {
        set({ phase: 'turn', pass: res.j.pass, expiresAt: res.j.expires_at, position: 0, ahead: 0, etaMinutes: 0 });
        forget();
        stop();
      } else if (res.status === 403) {
        turn = false;
        forget();
        join();
      } else if (res.status === 409 && res.j.status) {
        turn = false;
        if (typeof res.j.number === 'number') set({ number: res.j.number, phase: res.j.draw_pending ? 'draw' : state.phase });
        update(res.j.status);
      } else {
        throw new Error('pass failed: ' + res.status);
      }
    } catch {
      turn = false;
      retry(takeTurn);
    }
  }

  function connect() {
    if (!WS || stopped) return;
    const u = wsHost.replace(/^http/, 'ws').replace(/\/$/, '') + '/app/' + encodeURIComponent(key) + '?protocol=7&client=hibira-react-native-waitroom&version=' + SDK_VERSION;
    try {
      ws = new WS(u);
    } catch {
      ws = null;
      return;
    }
    ws.onmessage = (m) => {
      let fr;
      try {
        fr = JSON.parse(m.data);
      } catch {
        return;
      }
      if (fr.event === 'pusher:connection_established') {
        ws.send(JSON.stringify({ event: 'pusher:subscribe', data: { channel: 'cache-waitroom-' + room } }));
      } else if (fr.event === 'pusher_internal:subscription_succeeded') {
        live = true;
      } else if (fr.event === 'pusher:ping') {
        ws.send(JSON.stringify({ event: 'pusher:pong', data: {} }));
      } else if (fr.event === STATUS_EVENT) {
        try {
          update(typeof fr.data === 'string' ? JSON.parse(fr.data) : fr.data);
        } catch {
          // ignore
        }
      }
    };
    ws.onclose = () => {
      live = false;
      ws = null;
      later(connect, 15000 + Math.random() * 15000);
    };
  }

  async function poll() {
    try {
      const r = await f(base);
      if (r.ok) update(await r.json());
    } catch {
      // next round
    }
  }

  const watchdog = setInterval(() => {
    if (stopped || turn || !state.number) return;
    if (Date.now() - last > (live ? 25000 : 5000 + Math.random() * 3000)) {
      last = Date.now();
      poll();
    }
  }, 1000);

  function stop() {
    stopped = true;
    clearInterval(watchdog);
    for (const t of timers) clearTimeout(t);
    timers.clear();
    if (ws) {
      try {
        ws.onclose = null;
        ws.close();
      } catch {
        // ignore
      }
    }
  }

  (async () => {
    try {
      const v = storage && JSON.parse((await storage.getItem(storeKey)) || 'null');
      if (v?.ticket) ticket = v.ticket;
    } catch {
      // storage unavailable
    }
    if (stopped) return;
    join();
    connect();
  })();

  return {
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getState: () => state,
    leave: stop,
  };
}

/**
 * React hook: joins the room while `enabled` (default true) and returns
 * the store's state plus `headers`, ready to spread into fetch once
 * `phase` is 'turn'. Options as createWaitingRoom; pass AsyncStorage as
 * `storage` to keep the place across restarts.
 */
export function useWaitingRoom(options) {
  const { key, room, host, code, user, enabled = true } = options;
  const [state, setState] = useState(null);
  const store = useMemo(
    () => (enabled ? createWaitingRoom(options) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, room, host, code, user, enabled],
  );
  useEffect(() => {
    if (!store) return undefined;
    setState(store.getState());
    const off = store.subscribe(setState);
    return () => {
      off();
      store.leave();
    };
  }, [store]);
  const s = state ?? store?.getState() ?? null;
  return { ...(s ?? { phase: 'idle' }), headers: waitingRoomHeaders(room, s?.pass), leave: () => store?.leave() };
}
