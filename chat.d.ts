export const DEFAULT_CHAT_HOST: string;
export const CHAT_EVENTS: readonly string[];
export const TYPING_SHOW_MS: number;

export interface ChatMember {
  user_id: string;
  read_seq: number;
  role?: string;
}

export interface ChatConversation {
  id: string;
  name?: string;
  metadata?: Record<string, unknown>;
  members: ChatMember[];
  last_seq: number;
  created_at: string;
  updated_at: string;
  /** In conversation lists: messages after the user's read_seq that are not system messages. */
  unread?: number;
  /** With include: 'last_message' (or a list store with previews): the newest message the user may see. */
  last_message?: ChatMessage;
}

export interface ChatAttachment {
  id: string;
  name: string;
  content_type: string;
  size?: number;
  /** A download link, valid for an hour. */
  url?: string;
}

export interface ChatMessage {
  id: string;
  seq: number;
  /** The sender's user ID; absent on system messages. */
  sender?: string;
  name?: string;
  /** "text", or "system" for messages your server posts. */
  kind?: string;
  text: string;
  metadata?: Record<string, unknown>;
  created_at: string;
  edited_at?: string;
  deleted_at?: string;
  /** Each emoji and the members who reacted, in order. */
  reactions?: Record<string, string[]>;
  attachments?: ChatAttachment[];
  visible_to?: string[];
  /** The language text was written in. */
  language?: string;
  /** The text translated, by BCP 47 language tag. */
  translations?: Record<string, string>;
  /** The message this one quotes, as that message is now. */
  reply_to?: ChatQuote;
  /** Members the message mentions. */
  mentions?: string[];
  /** Set while the message is pinned. */
  pinned_at?: string;
  pinned_by?: string;
  /** Set on a forwarded copy: who wrote the original. */
  forwarded?: { sender?: string; name?: string };
  /** A preview of the first link in the text. */
  links?: ChatLinkPreview[];
}

/** The quoted message of a reply. */
export interface ChatQuote {
  seq: number;
  id?: string;
  sender?: string;
  name?: string;
  /** Up to 200 characters. */
  text?: string;
  attachment?: string;
  content_type?: string;
  deleted?: boolean;
}

/** A preview of a link, read by the server. */
export interface ChatLinkPreview {
  url: string;
  title?: string;
  description?: string;
  /** An https image. */
  image?: string;
  site?: string;
}

export interface ChatReport {
  id: string;
  conversation_id: string;
  seq: number;
  reported_by: string;
  reason: string;
  message: ChatMessage;
}

export interface SendInput {
  text?: string;
  name?: string;
  metadata?: Record<string, unknown>;
  attachments?: Pick<ChatAttachment, 'id' | 'name' | 'content_type'>[];
  visible_to?: string[];
  /** The seq of a message to quote. */
  reply_to?: number;
  /** Members to mention (notified even when their push is offline-only). */
  mentions?: string[];
  /** Send a copy of a message from another conversation the user is in. */
  forward?: { conversation: string; seq: number };
  /** false: no preview of the first link. */
  link_preview?: boolean;
}

/** A Blob, or what an image or document picker returns. */
export type UploadFile = Blob | { uri: string; name?: string; type?: string; size?: number };

export interface ChatClientOptions {
  /** The Hibira app ID. */
  appId: string;
  /** The user token, or a function returning one; called again before it expires and after a 401. */
  token?: string | (() => string | Promise<string>);
  /** Instead of token: a URL on your server that answers { token }. */
  tokenUrl?: string;
  /** A pusher-js client signed in as the user (pusher.signin()), for live events. */
  pusher?: unknown;
  /** The HTTP API host (default api.hibira.io); may include http://. */
  host?: string;
  fetch?: typeof fetch;
}

type Opts = { signal?: AbortSignal };
export type ChatEventHandler = (event: string, data: any) => void;

export interface SessionDescription {
  type: 'offer' | 'answer';
  sdp: string;
}

export interface CallParticipant {
  user_id: string;
  joined_at: string;
  seen_at: string;
  tracks: { name: string; kind: 'audio' | 'video' | 'screen' }[];
  audio_muted?: boolean;
  video_muted?: boolean;
}

export interface Call {
  id: string;
  app_id: string;
  conversation_id: string;
  started_by: string;
  video: boolean;
  created_at: string;
  answered_at?: string;
  participants: CallParticipant[];
  declined?: string[];
  metadata?: Record<string, unknown>;
  ended_at?: string;
  end_reason?: 'ended' | 'missed' | 'declined' | 'server' | 'limit';
}

export interface CallTracksRequest {
  session_description?: SessionDescription;
  tracks: ({ location: 'local'; mid: string; name: string; kind: 'audio' | 'video' | 'screen' } | { location: 'remote'; publisher: string; name: string })[];
}

export interface CallTracksAnswer {
  session_description?: SessionDescription;
  requires_immediate_renegotiation?: boolean;
  tracks: { mid?: string; name?: string; publisher?: string; error_code?: string; error_description?: string }[];
}

export interface ChatClient {
  /** The token's user (sub), once a token is known. */
  user(): string;
  currentUser(): Promise<string>;
  conversations(options?: { limit?: number; before?: string; include?: 'last_message' | 'last_message'[] } & Opts): Promise<{ conversations: ChatConversation[]; next: string }>;
  conversation(id: string, options?: Opts): Promise<ChatConversation>;
  messages(id: string, options?: { after?: number; last?: number; limit?: number } & Opts): Promise<{ messages: ChatMessage[]; last_seq: number }>;
  search(id: string, q: string, options?: { before?: number | string; limit?: number } & Opts): Promise<{ messages: ChatMessage[]; next: string }>;
  send(id: string, message: string | SendInput): Promise<{ message: ChatMessage; push?: { users: number; error?: string } }>;
  edit(id: string, seq: number, change: string | { text?: string; metadata?: Record<string, unknown> }): Promise<ChatMessage>;
  remove(id: string, seq: number): Promise<ChatMessage>;
  pin(id: string, seq: number): Promise<ChatMessage>;
  unpin(id: string, seq: number): Promise<ChatMessage>;
  /** Pinned messages, newest pin first. */
  pins(id: string, options?: { signal?: AbortSignal }): Promise<ChatMessage[]>;
  /** Sends a copy (text and files) of message seq of conversation from into id. */
  forward(id: string, from: string, seq: number, extra?: Omit<SendInput, 'forward'>): Promise<{ message: ChatMessage }>;
  react(id: string, seq: number, emoji: string, on?: boolean): Promise<ChatMessage>;
  report(id: string, seq: number, reason?: string): Promise<ChatReport>;
  read(id: string, seq: number): Promise<{ read_seq: number }>;
  typing(id: string, typing?: boolean): Promise<unknown>;
  translate(id: string, seq: number, language: string): Promise<ChatMessage>;
  /** Starts a call, or returns the one in progress (created: false). */
  startCall(id: string, options?: { video?: boolean; metadata?: Record<string, unknown> }): Promise<{ call: Call; created: boolean }>;
  /** The conversation's call in progress, or null. */
  activeCall(id: string, options?: Opts): Promise<Call | null>;
  joinCall(id: string, callId: string): Promise<{ call: Call; ice_servers: { urls: string[]; username?: string; credential?: string }[]; heartbeat_seconds: number; video: boolean }>;
  declineCall(id: string, callId: string): Promise<unknown>;
  leaveCall(id: string, callId: string): Promise<unknown>;
  callTracks(id: string, callId: string, body: CallTracksRequest): Promise<CallTracksAnswer>;
  closeCallTracks(id: string, callId: string, body: { mids: string[]; session_description?: SessionDescription; force?: boolean }): Promise<Partial<CallTracksAnswer>>;
  renegotiate(id: string, callId: string, answer: SessionDescription): Promise<unknown>;
  callState(id: string, callId: string, state: { audio_muted?: boolean; video_muted?: boolean }): Promise<{ call: Call }>;
  callHeartbeat(id: string, callId: string): Promise<{ call: Call }>;
  me(): Promise<{ user_id: string; language?: string | null }>;
  setLanguage(language: string | null): Promise<{ user_id: string; language?: string | null }>;
  upload(id: string, file: UploadFile, options?: { name?: string; type?: string; size?: number }): Promise<ChatAttachment>;
  on(handler: ChatEventHandler): () => void;
  onLive(handler: () => void): () => void;
  handleEvent(event: string, data: unknown): boolean;
  notifyLive(): void;
  attach(pusher: unknown): () => void;
}

export class ChatApiError extends Error {
  status: number;
  constructor(status: number, message?: string);
}

export function createChatClient(options: ChatClientOptions): ChatClient;
export function tokenUser(token: string): string;
export function messageText(message: ChatMessage | null | undefined, lang?: string | null): string;

export interface ConversationState {
  conversation: ChatConversation | null;
  messages: ChatMessage[];
  loading: boolean;
  loadingOlder: boolean;
  hasOlder: boolean;
  /** Members typing right now (not the user). */
  typing: string[];
  /** Each member's read_seq. */
  reads: Record<string, number>;
  /** Deleted, or the user was removed. */
  closed: boolean;
  error: unknown;
}

export interface ConversationStore {
  get(): ConversationState;
  subscribe(fn: () => void): () => void;
  start(): void;
  stop(): void;
  refresh(): Promise<void>;
  apply: ChatEventHandler;
  loadOlder(): Promise<void>;
  send(message: string | SendInput): Promise<ChatMessage>;
  edit(seq: number, change: string | { text?: string; metadata?: Record<string, unknown> }): Promise<ChatMessage>;
  remove(seq: number): Promise<ChatMessage>;
  /** Pins (on, default) or unpins a message for everyone. */
  pin(seq: number, on?: boolean): Promise<ChatMessage>;
  translate(seq: number, language: string): Promise<ChatMessage>;
  toggleReaction(seq: number, emoji: string): Promise<ChatMessage>;
  markRead(): Promise<void>;
  /** Call on every keystroke. */
  typing(): void;
  stopTyping(): Promise<void>;
  readBy(seq: number): string[];
}

export interface ConversationListState {
  conversations: ChatConversation[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  /** Unread messages across the loaded conversations. */
  unread: number;
  error: unknown;
}

export interface ConversationListStore {
  get(): ConversationListState;
  subscribe(fn: () => void): () => void;
  start(): void;
  stop(): void;
  refresh(): Promise<void>;
  apply: ChatEventHandler;
  loadMore(): Promise<void>;
}

export function createConversationStore(client: ChatClient, id: string, options?: { pageSize?: number }): ConversationStore;
export function createConversationListStore(client: ChatClient, options?: { pageSize?: number; previews?: boolean }): ConversationListStore;

export function useChatClient(options: Omit<ChatClientOptions, 'pusher'>): ChatClient;
export function useChatConversation(
  client: ChatClient,
  id: string,
  options?: { pageSize?: number },
): Omit<ConversationStore, 'get' | 'subscribe' | 'start' | 'stop'> & Omit<ConversationState, 'typing'> & { typingUsers: string[] };
export function useChatConversations(
  client: ChatClient,
  options?: { pageSize?: number; previews?: boolean },
): Omit<ConversationListStore, 'get' | 'subscribe' | 'start' | 'stop'> & ConversationListState;
