export const DEFAULT_WAITING_ROOM_HOST: string;

/** The cookie a waiting room gate reads the pass from: hibira_wr_<room>. */
export function passCookieName(room: string): string;
/** Headers that carry the pass to an API behind a waiting room gate ({} without a pass). */
export function waitingRoomHeaders(room: string, pass: string | null | undefined): Record<string, string>;

export class WaitingRoomError extends Error {
  /** code_required, bad_code, code_expired, code_used_up, user_required, bad_user, user_expired, captcha_failed, not_found ... */
  code: string;
  status: number;
}

export interface WaitingRoomStatus {
  room: string;
  title?: string;
  notice?: string;
  state: 'open' | 'paused' | 'closed';
  admitted: number;
  issued: number;
  waiting: number;
  admit_per_minute: number;
  starts_at?: string;
  maintenance_from?: string;
  maintenance_until?: string;
  invite_only?: boolean;
  channel: string;
  at: number;
}

export interface WaitingRoomState {
  phase: 'joining' | 'waiting' | 'draw' | 'turn' | 'closed' | 'error';
  number: number;
  /** 1 = next in line. */
  position: number;
  ahead: number;
  /** null while paused, in maintenance or before the start time. */
  etaMinutes: number | null;
  /** Set when phase is 'turn': send it with waitingRoomHeaders(room, pass). */
  pass: string | null;
  expiresAt: string | null;
  /** An access code let the app skip the line. */
  priority: boolean;
  /** Why the code sent along didn't count, when the room put the app in line anyway. */
  codeError: string | null;
  error: WaitingRoomError | null;
  status: WaitingRoomStatus | null;
}

export interface AsyncStorageLike {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface WaitingRoomOptions {
  /** The app key (public). */
  key: string;
  room: string;
  /** Default https://ws.hibira.io */
  host?: string;
  wsHost?: string;
  /** An access code or a signed invite: skips the line or opens an invite-only room. */
  code?: string;
  /** A user token signed by your server, for one-place-per-customer rooms. */
  user?: string;
  /** Keeps the place across app restarts, for example AsyncStorage. */
  storage?: AsyncStorageLike | null;
  fetch?: typeof fetch;
  WebSocket?: typeof WebSocket;
}

export interface WaitingRoomStore {
  subscribe(listener: (state: WaitingRoomState) => void): () => void;
  getState(): WaitingRoomState;
  leave(): void;
}

export function createWaitingRoom(options: WaitingRoomOptions): WaitingRoomStore;

export function useWaitingRoom(
  options: WaitingRoomOptions & { enabled?: boolean },
): (WaitingRoomState | { phase: 'idle' }) & Partial<WaitingRoomState> & { headers: Record<string, string>; leave(): void };
