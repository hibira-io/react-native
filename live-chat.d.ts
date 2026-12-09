import type { ReactElement } from 'react';

export const DEFAULT_LIVE_CHAT_URL: string;

/** A signed-in user. hash is HMAC-SHA256 of id with the workspace's identity secret, made on your server. */
export interface LiveChatUser {
  id: string;
  hash: string;
  name?: string;
  email?: string;
}

export interface LiveChatOptions {
  /** The workspace ID (Live Chat › Widget). */
  workspace: string;
  /** The iOS bundle ID / Android package name listed in Live Chat › Mobile apps. */
  appId: string;
  user?: LiveChatUser;
  /** A guest's name and email, when the app knows them (not verified). */
  name?: string;
  email?: string;
  /** The screen that opened the chat ("orders/42"); the team sees app://<app ID>/<screen>. */
  screen?: string;
  /** 'sales' marks a new conversation as a sales inquiry. */
  topic?: 'sales';
  /** BCP 47 language ("ja", "zh-TW"); the device's by default. */
  language?: string;
  /** A colour that wins over the workspace's ("#e5484d"). */
  color?: string;
  /** Live Chat's address; change it only for a self-hosted Hibira. */
  baseUrl?: string;
}

export type LiveChatEvent = { type: 'ready' } | { type: 'close' } | { type: 'message'; name: string; text: string };

export function liveChatURL(options: LiveChatOptions): string;
export function parseLiveChatEvent(data: unknown): LiveChatEvent | null;
export function staysInChat(url: string, baseUrl?: string): boolean;

export interface LiveChatProps extends LiveChatOptions {
  onEvent?: (event: LiveChatEvent) => void;
  /** The visitor closed the chat. */
  onClose?: () => void;
  /** The WebView's style (flex: 1 by default). */
  style?: object;
}

/** The chat in a web view (react-native-webview); render it full screen. */
export function LiveChat(props: LiveChatProps): ReactElement;
