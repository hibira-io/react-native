import type { Call, ChatClient } from './chat.js';

export type { Call, CallParticipant } from './chat.js';

export const CALL_ACTIONS: readonly ['started', 'joined', 'left', 'declined', 'tracks', 'state', 'ended'];

/** A chat.call event. */
export interface CallEvent {
  conversation_id: string;
  action: (typeof CALL_ACTIONS)[number];
  user_id?: string;
  call: Call;
}

/** Binds chat.call on a signed-in pusher-js client; returns unbind. */
export function onCallEvents(pusher: unknown, handler: (data: CallEvent) => void): () => void;

export interface CallOptions {
  /** A pusher-js client signed in as the user, to follow chat.call events. */
  pusher?: unknown;
  /** Publish the camera (default: the call's video setting). */
  video?: boolean;
  /** Publish the microphone (default true). */
  audio?: boolean;
  /** A MediaStream to publish instead of asking for the camera and microphone. */
  stream?: any;
  /** react-native-webrtc's exports (default: the globals, after its registerGlobals()). */
  rtc?: { RTCPeerConnection: any; mediaDevices?: any; MediaStream?: any };
  metadata?: Record<string, unknown>;
}

export interface CallSession {
  readonly callId: string;
  readonly conversationId: string;
  readonly call: Call;
  readonly ended: boolean;
  readonly localStream: any;
  /** The other participants' audio and video, by user ID. */
  readonly remoteStreams: Map<string, any>;
  readonly audioMuted: boolean;
  readonly videoMuted: boolean;
  participants(): Call['participants'];
  on(fn: (session: CallSession) => void): () => void;
  setMuted(muted: boolean): Promise<void>;
  setCamera(on: boolean): Promise<void>;
  leave(): Promise<void>;
}

export function joinCall(client: ChatClient, conversationId: string, callId: string, options?: CallOptions): Promise<CallSession>;
export function startCall(client: ChatClient, conversationId: string, options?: CallOptions): Promise<CallSession>;

export interface CallView {
  call: Call | null;
  participants: Call['participants'];
  localStream: any;
  remoteStreams: Map<string, any>;
  audioMuted: boolean;
  videoMuted: boolean;
  ended: boolean;
}

/** Re-renders on every change of a call session. */
export function useCall(session: CallSession | null | undefined): CallView;

/** The call ringing for this user right now, from chat.call events, or null. */
export function useIncomingCall(pusher: unknown, userId: string): Call | null;
