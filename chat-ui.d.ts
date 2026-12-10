import type { ReactElement, ReactNode, ComponentType } from 'react';
import type { ChatAttachment, ChatClient, ChatConversation, ChatMessage, UploadFile } from './chat';

export interface ChatTheme {
  dark: boolean;
  accent: string;
  onAccent: string;
  background: string;
  surface: string;
  text: string;
  mutedText: string;
  border: string;
  ownBubble: string;
  ownBubbleText: string;
  otherBubble: string;
  otherBubbleText: string;
  danger: string;
  radius: number;
  fontSize: number;
}

export type ChatUIStringKey =
  | 'chats' | 'noConversations' | 'noMessages' | 'placeholder' | 'send' | 'attach' | 'typingOne' | 'typingMany'
  | 'edited' | 'deleted' | 'seen' | 'today' | 'yesterday' | 'loading' | 'react' | 'copy' | 'edit' | 'delete'
  | 'translate' | 'report' | 'cancel' | 'save' | 'editing' | 'closed' | 'retry' | 'loadError' | 'sendError'
  | 'attachment' | 'you' | 'reported' | 'reply' | 'replyingTo' | 'pin' | 'unpin' | 'pinned' | 'forward'
  | 'forwardedFrom' | 'quoteDeleted' | 'search' | 'searchPlaceholder' | 'noResults';
export type ChatUIStrings = Record<ChatUIStringKey, string>;

/** Built-in strings: en, zh-TW, zh-CN, ja, ko, th, vi. */
export const CHAT_UI_STRINGS: Record<string, ChatUIStrings>;
export const lightTheme: ChatTheme;
export const darkTheme: ChatTheme;
export const DEFAULT_REACTIONS: string[];

export function chatUIStrings(locale?: string | null): ChatUIStrings;

export interface ChatUIProviderProps {
  /** Overrides on lightTheme (pass darkTheme for dark mode). */
  theme?: Partial<ChatTheme>;
  /** A BCP 47 tag: picks the built-in strings. */
  locale?: string;
  /** Overrides on the built-in strings. */
  strings?: Partial<ChatUIStrings>;
  /** How a user ID is shown (default: the ID). */
  displayName?: (userId: string) => string;
  /** A picture for a user ID, or null for initials. */
  avatarUrl?: (userId: string) => string | null | undefined;
  children?: ReactNode;
}
export function ChatUIProvider(props: ChatUIProviderProps): ReactElement;
export function useChatUI(): {
  theme: ChatTheme;
  strings: ChatUIStrings;
  locale?: string;
  displayName: (userId: string) => string;
  avatarUrl: (userId: string) => string | null | undefined;
};

export function Avatar(props: { userId?: string; name?: string; size?: number }): ReactElement;

export interface ConversationListProps {
  client: ChatClient;
  onSelect?: (conversation: ChatConversation) => void;
  /** The row title (default: the name, or the other members' names). */
  title?: (conversation: ChatConversation) => string;
  /** Show each conversation's last message (default true). */
  previews?: boolean;
  pageSize?: number;
  ListHeaderComponent?: ComponentType<any> | ReactElement | null;
  /** A React Native style for the outer view. */
  style?: unknown;
}
export function ConversationList(props: ConversationListProps): ReactElement;

export interface ConversationViewProps {
  client: ChatClient;
  conversationId: string;
  pageSize?: number;
  /** Shows a file button: return a file for client.upload(), or null when the user cancels. */
  onPickAttachment?: () => Promise<UploadFile | null | undefined>;
  /** Opens a tapped attachment (default: Linking.openURL). */
  onOpenAttachment?: (attachment: ChatAttachment) => void;
  /** Adds Copy to the long-press menu (pass Clipboard.setStringAsync from expo-clipboard). */
  onCopy?: (text: string) => void;
  /** The quick reactions on a long press. */
  reactions?: string[];
  /** Show messages translated into this language, and offer Translate. */
  language?: string;
  /** Show senders' names above their messages (default: in groups of 3+). */
  showNames?: boolean;
  /** Adds Forward to the long-press menu: pick where to send it, then call client.forward(). */
  onForward?: (message: ChatMessage) => void;
  /** Adds Pin and Unpin to the long-press menu and the pinned bar on top (default true). */
  pins?: boolean;
  /** A React Native style for the outer view. */
  style?: unknown;
}
export function ConversationView(props: ConversationViewProps): ReactElement;

export interface ComposerProps {
  onSend: (text: string) => Promise<unknown> | unknown;
  /** The message being answered: shows a "Replying to" bar. */
  replyTo?: ChatMessage | null;
  onCancelReply?: () => void;
  onTyping?: () => void;
  onPickAttachment?: () => void;
  editing?: ChatMessage | null;
  onCancelEdit?: () => void;
  disabled?: boolean;
  placeholder?: string;
}
export function Composer(props: ComposerProps): ReactElement;
export function TypingIndicator(props: { users: string[] }): ReactElement | null;

export interface MessageSearchProps {
  client: ChatClient;
  conversationId: string;
  /** Called with the message the user taps. */
  onSelect?: (message: ChatMessage) => void;
  style?: unknown;
}
/** A search field and the matching messages of one conversation. */
export function MessageSearch(props: MessageSearchProps): ReactElement;

export interface MessageRow {
  key: string;
  type: 'day' | 'system' | 'message';
  label?: string;
  message?: ChatMessage;
  first?: boolean;
  last?: boolean;
}
export function messageRows(messages: ChatMessage[], options?: { strings?: ChatUIStrings; gapMinutes?: number }): MessageRow[];
export function previewText(
  message: ChatMessage | null | undefined,
  options?: { strings?: ChatUIStrings; displayName?: (id: string) => string; me?: string; language?: string },
): string;
export function conversationTitle(conversation: ChatConversation, options?: { me?: string; displayName?: (id: string) => string }): string;
export function formatListTime(iso: string, strings: ChatUIStrings, now?: Date): string;
export function initials(name: string): string;
