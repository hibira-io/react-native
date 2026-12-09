import type { ReactElement } from 'react';
import type { HibiraPush } from './push';

export const DEFAULT_ENDPOINT: string;
/** A new session starts after this long in the background (30 minutes). */
export const SESSION_GAP_MS: number;

export type InAppLayout = 'modal' | 'banner_top' | 'banner_bottom' | 'fullscreen';

export interface InAppButton {
  id: string;
  label: string;
  action: 'url' | 'deeplink' | 'dismiss' | 'tag';
  url?: string;
  tag_key?: string;
  tag_value?: string;
}

export interface InAppMessage {
  id: string;
  name?: string;
  priority?: number;
  start_at?: string;
  end_at?: string;
  trigger?: { type: 'session_start' } | { type: 'event'; event: string; delay_seconds?: number };
  frequency?: { type: 'once' } | { type: 'every_session' } | { type: 'limited'; max?: number; gap_hours?: number };
  content: {
    layout?: InAppLayout;
    title?: string;
    body?: string;
    image_url?: string;
    buttons?: InAppButton[];
  };
}

export interface InAppShown {
  [messageId: string]: { n: number; last: number };
}

export interface InAppStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface InAppMessagesConfig {
  /** Messages use the device's segments and language, tag buttons set tags, sessions are reported. */
  push?: HibiraPush;
  /** Needed without push. */
  instanceId?: string;
  endpoint?: string;
  /** AsyncStorage-like store for how often each message was shown. */
  storage?: InAppStorage | null;
  /** Language for visitors without a registered device. */
  locale?: string;
  appVersion?: string;
  /** Return true to handle a button yourself. */
  onAction?: (event: { message: InAppMessage; button: InAppButton }) => boolean | void;
  fetch?: typeof fetch;
}

export class InAppMessages {
  constructor(config: InAppMessagesConfig);
  readonly instanceId: string;
  readonly messages: InAppMessage[];
  /** The message on screen, or null. */
  readonly current: InAppMessage | null;
  onAction?: InAppMessagesConfig['onAction'];
  subscribe(fn: (message: InAppMessage | null) => void): () => void;
  /** Starts a session now and after each return to the app from 30+ minutes away. Returns a stop function. */
  start(): () => void;
  /** Shows the messages set to trigger on this event. */
  trigger(event: string): Promise<void>;
  stop(): void;
  resetFrequency(): Promise<void>;
  press(button: InAppButton): void;
  dismiss(): void;
}

export interface InAppTheme {
  background?: string;
  text?: string;
  muted?: string;
  border?: string;
  accent?: string;
  onAccent?: string;
}

export function useInAppMessage(messages: InAppMessages | null | undefined): InAppMessage | null;
export function InAppMessageHost(props: { messages: InAppMessages; theme?: InAppTheme; dark?: boolean; locale?: string }): ReactElement | null;

export function closeLabel(locale?: string): string;
export function safeLink(url: unknown): boolean;
export function eligible(m: InAppMessage, shown?: InAppShown, session?: Set<string>, now?: number): boolean;
export function pick(
  messages: InAppMessage[],
  match: (m: InAppMessage) => boolean,
  shown?: InAppShown,
  session?: Set<string>,
  now?: number,
): InAppMessage | null;
