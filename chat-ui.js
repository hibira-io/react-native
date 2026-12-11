/**
 * Ready-made chat screens for the Hibira Chat API on React Native and Expo:
 * a conversation list and a conversation view (messages, composer, typing,
 * read receipts, reactions, edits, attachments, translations), built only
 * on React Native's own components and themable.
 *
 *   import { ChatUIProvider, ConversationList, ConversationView } from '@hibira-io/react-native/chat-ui';
 */
import { createContext, createElement as h, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { messageText, useChatConversation, useChatConversations } from './chat.js';
import { CHAT_UI_STRINGS } from './chat-ui-strings.js';

export { CHAT_UI_STRINGS };

/** The default light theme. */
export const lightTheme = {
  dark: false,
  accent: '#2f6fed',
  onAccent: '#ffffff',
  background: '#ffffff',
  surface: '#f2f3f5',
  text: '#16181d',
  mutedText: '#6b7280',
  border: '#e5e7eb',
  ownBubble: '#2f6fed',
  ownBubbleText: '#ffffff',
  otherBubble: '#f2f3f5',
  otherBubbleText: '#16181d',
  danger: '#d93036',
  radius: 18,
  fontSize: 16,
};

/** The default dark theme. */
export const darkTheme = {
  ...lightTheme,
  dark: true,
  accent: '#5b8cff',
  background: '#0f1115',
  surface: '#1c1f26',
  text: '#f3f4f6',
  mutedText: '#9ca3af',
  border: '#2a2e37',
  ownBubble: '#3a6ff0',
  otherBubble: '#1c1f26',
  otherBubbleText: '#f3f4f6',
  danger: '#ff6369',
};

/** The reactions offered on a long press, in order. */
export const DEFAULT_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

/** Picks the built-in strings closest to a BCP 47 tag (en when none fits). */
export function chatUIStrings(locale) {
  const tag = String(locale ?? 'en');
  if (CHAT_UI_STRINGS[tag]) return CHAT_UI_STRINGS[tag];
  const lower = tag.toLowerCase();
  if (lower.startsWith('zh')) {
    return /hant|tw|hk|mo/.test(lower) ? CHAT_UI_STRINGS['zh-TW'] : CHAT_UI_STRINGS['zh-CN'];
  }
  return CHAT_UI_STRINGS[lower.split(/[-_]/)[0]] ?? CHAT_UI_STRINGS.en;
}

const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));

const Ctx = createContext(null);

/**
 * Theme, strings and how users are shown, for every chat component inside.
 * displayName(userId) and avatarUrl(userId) come from your own user data.
 */
export function ChatUIProvider({ theme, locale, strings, displayName, avatarUrl, children }) {
  const value = useMemo(
    () => ({
      theme: { ...lightTheme, ...theme },
      strings: { ...chatUIStrings(locale), ...strings },
      locale,
      displayName: displayName ?? ((id) => id),
      avatarUrl: avatarUrl ?? (() => null),
    }),
    [theme, locale, strings, displayName, avatarUrl],
  );
  return h(Ctx.Provider, { value }, children);
}

/** The provider's theme, strings and user helpers (defaults without one). */
export function useChatUI() {
  return (
    useContext(Ctx) ?? {
      theme: lightTheme,
      strings: CHAT_UI_STRINGS.en,
      locale: 'en',
      displayName: (id) => id,
      avatarUrl: () => null,
    }
  );
}

const AVATAR_COLORS = ['#e5484d', '#f76b15', '#ffb224', '#30a46c', '#12a594', '#0090ff', '#6e56cf', '#d6409f'];

function hash(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) n = (n * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(n);
}

/** Up to two initials of a name. */
export function initials(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const chars = (w) => Array.from(w);
  if (words.length === 1) return chars(words[0]).slice(0, 2).join('').toUpperCase();
  return (chars(words[0])[0] + chars(words[words.length - 1])[0]).toUpperCase();
}

/** A user's picture, or their initials on a colour picked from their ID. */
export function Avatar({ userId, name, size = 36 }) {
  const { displayName, avatarUrl } = useChatUI();
  const uri = userId ? avatarUrl(userId) : null;
  const shape = { width: size, height: size, borderRadius: size / 2 };
  if (uri) return h(Image, { source: { uri }, style: shape, accessibilityIgnoresInvertColors: true });
  const label = name ?? (userId ? displayName(userId) : '');
  return h(
    View,
    { style: [shape, styles.center, { backgroundColor: AVATAR_COLORS[hash(userId ?? label) % AVATAR_COLORS.length] }] },
    h(Text, { style: { color: '#fff', fontWeight: '600', fontSize: size * 0.4 } }, initials(label)),
  );
}

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** "14:05" today, "Yesterday", or a short date. */
export function formatListTime(iso, strings, now = new Date()) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  if (dayKey(d) === dayKey(now)) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (dayKey(d) === dayKey(y)) return strings.yesterday;
  return d.getFullYear() === now.getFullYear() ? `${d.getMonth() + 1}/${d.getDate()}` : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

function formatDay(iso, strings, now = new Date()) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  if (dayKey(d) === dayKey(now)) return strings.today;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (dayKey(d) === dayKey(y)) return strings.yesterday;
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

const clock = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** The one-line preview of a message in a conversation list. */
export function previewText(message, { strings, displayName, me, language } = {}) {
  const s = strings ?? CHAT_UI_STRINGS.en;
  if (!message) return '';
  if (message.deleted_at) return s.deleted;
  let text = messageText(message, language).replace(/\s+/g, ' ').trim();
  if (!text && message.attachments?.length) text = `📎 ${message.attachments[0].name || s.attachment}`;
  if (message.kind === 'system' || !message.sender) return text;
  const who = message.sender === me ? s.you : (message.name ?? displayName?.(message.sender) ?? message.sender);
  return `${who}: ${text}`;
}

/** The title of a conversation: its name, or the other members' names. */
export function conversationTitle(conversation, { me, displayName } = {}) {
  if (conversation?.name) return conversation.name;
  const others = (conversation?.members ?? []).map((m) => m.user_id).filter((id) => id !== me);
  return others.map((id) => displayName?.(id) ?? id).join(', ') || conversation?.id || '';
}

/**
 * The user's conversations, latest first, with a preview line, time and
 * unread count. Live: new messages move a conversation to the top.
 */
export function ConversationList({ client, onSelect, title, previews = true, pageSize, ListHeaderComponent, style }) {
  const ui = useChatUI();
  const { theme: t, strings: s } = ui;
  const list = useChatConversations(client, { pageSize, previews });
  const me = client.user();
  const renderItem = useCallback(
    ({ item: c }) => {
      const name = title ? title(c) : conversationTitle(c, { me, displayName: ui.displayName });
      const others = c.members?.filter((m) => m.user_id !== me) ?? [];
      const unread = c.unread ?? 0;
      return h(
        Pressable,
        {
          onPress: () => onSelect?.(c),
          accessibilityRole: 'button',
          accessibilityLabel: unread ? `${name}, ${unread}` : name,
          style: ({ pressed }) => [styles.row, { backgroundColor: pressed ? t.surface : t.background, borderBottomColor: t.border }],
          testID: `conversation-${c.id}`,
        },
        h(Avatar, { userId: others.length === 1 ? others[0].user_id : c.id, name: others.length === 1 ? undefined : name, size: 48 }),
        h(
          View,
          { style: styles.rowBody },
          h(
            View,
            { style: styles.rowTop },
            h(Text, { style: [styles.rowTitle, { color: t.text, fontWeight: unread ? '700' : '600' }], numberOfLines: 1 }, name),
            h(Text, { style: [styles.small, { color: unread ? t.accent : t.mutedText }] }, formatListTime(c.last_message?.created_at ?? c.updated_at, s)),
          ),
          h(
            View,
            { style: styles.rowTop },
            h(
              Text,
              { style: [styles.preview, { color: unread ? t.text : t.mutedText }], numberOfLines: 1 },
              previewText(c.last_message, { strings: s, displayName: ui.displayName, me, language: ui.locale }),
            ),
            unread
              ? h(View, { style: [styles.badge, { backgroundColor: t.accent }] }, h(Text, { style: [styles.badgeText, { color: t.onAccent }] }, unread > 99 ? '99+' : String(unread)))
              : null,
          ),
        ),
      );
    },
    [t, s, ui, me, onSelect, title],
  );
  if (list.loading && !list.conversations.length) return h(Center, { theme: t }, h(ActivityIndicator, { color: t.accent }));
  return h(FlatList, {
    style: [{ flex: 1, backgroundColor: t.background }, style],
    data: list.conversations,
    keyExtractor: (c) => c.id,
    renderItem,
    ListHeaderComponent,
    ListEmptyComponent: h(Center, { theme: t }, h(Text, { style: { color: t.mutedText } }, s.noConversations)),
    onEndReached: () => list.hasMore && list.loadMore(),
    onEndReachedThreshold: 0.5,
    refreshing: false,
    onRefresh: () => list.refresh(),
    ListFooterComponent: list.loadingMore ? h(ActivityIndicator, { style: { margin: 16 }, color: t.accent }) : null,
  });
}

function Center({ theme, children }) {
  return h(View, { style: [styles.center, { flex: 1, padding: 24, backgroundColor: theme.background }] }, children);
}

/**
 * Turns loaded messages into the rows of an inverted list: newest first,
 * with day separators, and each message marked as the first or last of a
 * run by the same sender.
 */
export function messageRows(messages, { strings, gapMinutes = 5 } = {}) {
  const rows = [];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    const prev = messages[i - 1];
    const next = messages[i + 1];
    const t = Date.parse(m.created_at);
    const newDay = !prev || dayKey(new Date(prev.created_at)) !== dayKey(new Date(m.created_at));
    if (newDay && !Number.isNaN(t)) rows.push({ key: `day-${m.seq}`, type: 'day', label: formatDay(m.created_at, strings ?? CHAT_UI_STRINGS.en) });
    const joins = (a, b) =>
      a && b && a.sender && a.sender === b.sender && a.kind !== 'system' && b.kind !== 'system' &&
      Math.abs(Date.parse(b.created_at) - Date.parse(a.created_at)) < gapMinutes * 60000 &&
      dayKey(new Date(a.created_at)) === dayKey(new Date(b.created_at));
    rows.push({ key: `m-${m.seq}`, type: m.kind === 'system' ? 'system' : 'message', message: m, first: !joins(prev, m), last: !joins(m, next) });
  }
  return rows.reverse();
}

/** The quoted message of a reply, inside the bubble. */
function Quote({ q, mine }) {
  const { theme: t, strings: s, displayName } = useChatUI();
  const fg = mine ? t.ownBubbleText : t.otherBubbleText;
  const body = q.deleted ? s.quoteDeleted : q.text || (q.attachment ? `📎 ${q.attachment}` : '');
  return h(
    View,
    { style: [styles.quote, { borderLeftColor: mine ? t.onAccent : t.accent, backgroundColor: mine ? 'rgba(255,255,255,0.16)' : t.background }], testID: `quote-${q.seq}` },
    h(Text, { style: { color: fg, fontSize: 12, fontWeight: '600', opacity: 0.85 }, numberOfLines: 1 }, q.name ?? displayName(q.sender ?? '')),
    h(Text, { style: { color: fg, fontSize: 13, opacity: 0.85, fontStyle: q.deleted ? 'italic' : 'normal' }, numberOfLines: 2 }, body),
  );
}

/** A preview of the first link: tap opens it. */
function LinkCard({ link, mine }) {
  const { theme: t } = useChatUI();
  if (!/^https?:\/\//.test(link.url ?? '') || !(link.title || link.description)) return null;
  const fg = mine ? t.ownBubbleText : t.otherBubbleText;
  let host = link.site ?? '';
  if (!host) host = link.url.replace(/^https?:\/\//, '').split('/')[0];
  return h(
    Pressable,
    { onPress: () => Linking.openURL(link.url), accessibilityRole: 'link', style: [styles.link, { borderColor: mine ? 'rgba(255,255,255,0.35)' : t.border }] },
    /^https:\/\//.test(link.image ?? '') ? h(Image, { source: { uri: link.image }, style: styles.linkImage, resizeMode: 'cover' }) : null,
    h(
      View,
      { style: { flex: 1 } },
      h(Text, { style: { color: fg, fontSize: 11, opacity: 0.7 }, numberOfLines: 1 }, host),
      link.title ? h(Text, { style: { color: fg, fontSize: 14, fontWeight: '600' }, numberOfLines: 1 }, link.title) : null,
      link.description ? h(Text, { style: { color: fg, fontSize: 12, opacity: 0.8 }, numberOfLines: 2 }, link.description) : null,
    ),
  );
}

function Bubble({ message: m, mine, first, last, seen, onLongPress, onReact, onOpenAttachment, me, language, showName }) {
  const { theme: t, strings: s, displayName } = useChatUI();
  const deleted = !!m.deleted_at;
  const bg = mine ? t.ownBubble : t.otherBubble;
  const fg = mine ? t.ownBubbleText : t.otherBubbleText;
  const text = deleted ? s.deleted : messageText(m, language);
  const translated = !deleted && language && m.translations?.[language] && m.language !== language;
  const r = t.radius;
  const corners = mine
    ? { borderTopRightRadius: first ? r : 6, borderBottomRightRadius: last ? r : 6 }
    : { borderTopLeftRadius: first ? r : 6, borderBottomLeftRadius: last ? r : 6 };
  const reactions = Object.entries(m.reactions ?? {}).filter(([, users]) => users.length);
  return h(
    View,
    { style: [styles.msgRow, { justifyContent: mine ? 'flex-end' : 'flex-start', marginTop: first ? 8 : 2 }] },
    !mine ? h(View, { style: { width: 32, marginRight: 8, justifyContent: 'flex-end' } }, last ? h(Avatar, { userId: m.sender, name: m.name, size: 32 }) : null) : null,
    h(
      View,
      { style: { maxWidth: '78%', alignItems: mine ? 'flex-end' : 'flex-start' } },
      showName && first && !mine ? h(Text, { style: [styles.small, { color: t.mutedText, marginBottom: 2, marginLeft: 4 }] }, m.name ?? displayName(m.sender)) : null,
      h(
        Pressable,
        {
          onLongPress: deleted ? undefined : onLongPress,
          delayLongPress: 300,
          accessibilityHint: deleted ? undefined : s.react,
          testID: `message-${m.seq}`,
          style: [styles.bubble, { backgroundColor: bg, borderRadius: r }, corners, deleted && { backgroundColor: 'transparent', borderWidth: 1, borderColor: t.border }],
        },
        !deleted && m.forwarded
          ? h(Text, { style: { color: fg, fontSize: 12, fontStyle: 'italic', opacity: 0.8, marginBottom: 2 } }, `↪ ${fill(s.forwardedFrom, { name: m.forwarded.name ?? displayName(m.forwarded.sender ?? '') })}`)
          : null,
        !deleted && m.reply_to ? h(Quote, { q: m.reply_to, mine }) : null,
        ...(m.attachments ?? []).map((a) =>
          a.content_type?.startsWith('image/') && a.url
            ? h(
                Pressable,
                { key: a.id, onPress: () => (onOpenAttachment ? onOpenAttachment(a) : Linking.openURL(a.url)) },
                h(Image, { source: { uri: a.url }, style: styles.image, resizeMode: 'cover', accessibilityLabel: a.name }),
              )
            : h(
                Pressable,
                { key: a.id, onPress: () => (onOpenAttachment ? onOpenAttachment(a) : a.url && Linking.openURL(a.url)), style: [styles.file, { borderColor: mine ? 'rgba(255,255,255,0.35)' : t.border }] },
                h(Text, { style: { color: fg, fontSize: 14 }, numberOfLines: 1 }, `📎 ${a.name}`),
              ),
        ),
        text ? h(Text, { style: { color: deleted ? t.mutedText : fg, fontSize: t.fontSize, fontStyle: deleted ? 'italic' : 'normal' }, selectable: !deleted }, text) : null,
        !deleted && m.links?.[0] ? h(LinkCard, { link: m.links[0], mine }) : null,
        h(
          Text,
          { style: [styles.meta, { color: deleted ? t.mutedText : mine ? 'rgba(255,255,255,0.75)' : t.mutedText }] },
          [m.pinned_at && !deleted ? '📌 ' : '', translated ? `${s.translate} · ` : '', m.edited_at && !deleted ? `${s.edited} · ` : '', clock(m.created_at)].join(''),
        ),
      ),
      reactions.length
        ? h(
            View,
            { style: [styles.reactions, { justifyContent: mine ? 'flex-end' : 'flex-start' }] },
            ...reactions.map(([emoji, users]) =>
              h(
                Pressable,
                {
                  key: emoji,
                  onPress: () => onReact(emoji),
                  accessibilityRole: 'button',
                  accessibilityLabel: `${emoji} ${users.length}`,
                  style: [styles.chip, { backgroundColor: users.includes(me) ? t.accent + '22' : t.surface, borderColor: users.includes(me) ? t.accent : t.border }],
                },
                h(Text, { style: { fontSize: 13, color: t.text } }, `${emoji} ${users.length}`),
              ),
            ),
          )
        : null,
      seen ? h(Text, { style: [styles.small, { color: t.mutedText, marginTop: 2 }] }, s.seen) : null,
    ),
  );
}

function ActionSheet({ visible, onClose, reactions, onReact, actions }) {
  const { theme: t, strings: s } = useChatUI();
  return h(
    Modal,
    { visible, transparent: true, animationType: 'fade', onRequestClose: onClose },
    h(
      Pressable,
      { style: styles.backdrop, onPress: onClose, accessibilityLabel: s.cancel },
      h(
        Pressable,
        { style: [styles.sheet, { backgroundColor: t.background }], onPress: () => {} },
        h(
          View,
          { style: [styles.reactionPicker, { borderBottomColor: t.border }] },
          ...reactions.map((e) =>
            h(Pressable, { key: e, onPress: () => onReact(e), accessibilityRole: 'button', accessibilityLabel: `${s.react} ${e}`, style: styles.reactionButton }, h(Text, { style: { fontSize: 28 } }, e)),
          ),
        ),
        ...actions.map((a) =>
          h(
            Pressable,
            { key: a.label, onPress: a.onPress, accessibilityRole: 'button', style: ({ pressed }) => [styles.action, pressed && { backgroundColor: t.surface }] },
            h(Text, { style: { fontSize: 16, color: a.danger ? t.danger : t.text } }, a.label),
          ),
        ),
        h(
          Pressable,
          { onPress: onClose, accessibilityRole: 'button', style: [styles.action, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }] },
          h(Text, { style: { fontSize: 16, color: t.mutedText, fontWeight: '600' } }, s.cancel),
        ),
      ),
    ),
  );
}

/** "Ann is typing…" for the members typing now. */
export function TypingIndicator({ users }) {
  const { theme: t, strings: s, displayName } = useChatUI();
  if (!users?.length) return null;
  const text = users.length === 1 ? fill(s.typingOne, { name: displayName(users[0]) }) : fill(s.typingMany, { count: users.length });
  return h(Text, { style: [styles.small, { color: t.mutedText, paddingHorizontal: 16, paddingVertical: 4 }], accessibilityLiveRegion: 'polite' }, text);
}

/**
 * The message box: grows with the text, tells the others the user is
 * typing, and offers a file button when onPickAttachment is given.
 */
export function Composer({ onSend, onTyping, onPickAttachment, editing, onCancelEdit, replyTo, onCancelReply, disabled, placeholder }) {
  const { theme: t, strings: s, displayName } = useChatUI();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (editing) setText(editing.text ?? '');
  }, [editing]);
  const submit = async () => {
    const value = text.trim();
    if (!value || busy) return;
    setBusy(true);
    try {
      await onSend(value);
      setText('');
    } finally {
      setBusy(false);
    }
  };
  const canSend = !!text.trim() && !busy && !disabled;
  return h(
    View,
    { style: { backgroundColor: t.background, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border } },
    editing
      ? h(
          View,
          { style: [styles.editBar, { backgroundColor: t.surface }] },
          h(Text, { style: [styles.small, { color: t.mutedText, flex: 1 }] }, s.editing),
          h(Pressable, { onPress: () => { setText(''); onCancelEdit?.(); }, accessibilityRole: 'button', hitSlop: 8 }, h(Text, { style: [styles.small, { color: t.accent }] }, s.cancel)),
        )
      : replyTo
        ? h(
            View,
            { style: [styles.editBar, { backgroundColor: t.surface, borderLeftWidth: 3, borderLeftColor: t.accent }], testID: 'chat-replying' },
            h(
              View,
              { style: { flex: 1 } },
              h(Text, { style: [styles.small, { color: t.text, fontWeight: '600' }], numberOfLines: 1 }, fill(s.replyingTo, { name: replyTo.name ?? displayName(replyTo.sender ?? '') })),
              h(Text, { style: [styles.small, { color: t.mutedText }], numberOfLines: 1 }, messageText(replyTo) || s.attachment),
            ),
            h(Pressable, { onPress: onCancelReply, accessibilityRole: 'button', accessibilityLabel: s.cancel, hitSlop: 8 }, h(Text, { style: { color: t.mutedText, fontSize: 16 } }, '✕')),
          )
        : null,
    h(
      View,
      { style: styles.composer },
      onPickAttachment && !editing
        ? h(
            Pressable,
            { onPress: onPickAttachment, disabled: disabled || busy, accessibilityRole: 'button', accessibilityLabel: s.attach, style: [styles.roundButton, { backgroundColor: t.surface }], testID: 'chat-attach' },
            h(Text, { style: { fontSize: 22, color: t.mutedText, lineHeight: 24 } }, '+'),
          )
        : null,
      h(TextInput, {
        value: text,
        onChangeText: (v) => {
          setText(v);
          if (v && !editing) onTyping?.();
        },
        placeholder: placeholder ?? s.placeholder,
        placeholderTextColor: t.mutedText,
        editable: !disabled,
        multiline: true,
        style: [styles.input, { color: t.text, backgroundColor: t.surface, fontSize: t.fontSize }],
        accessibilityLabel: placeholder ?? s.placeholder,
        testID: 'chat-input',
      }),
      h(
        Pressable,
        { onPress: submit, disabled: !canSend, accessibilityRole: 'button', accessibilityLabel: editing ? s.save : s.send, style: [styles.roundButton, { backgroundColor: canSend ? t.accent : t.surface }], testID: 'chat-send' },
        busy ? h(ActivityIndicator, { color: t.onAccent, size: 'small' }) : h(Text, { style: { fontSize: 18, fontWeight: '700', color: canSend ? t.onAccent : t.mutedText } }, editing ? '✓' : '↑'),
      ),
    ),
  );
}

/**
 * One conversation, ready to use: messages (older pages load as the user
 * scrolls up), day separators, the composer, typing, "Seen", reactions,
 * and a long-press menu to react, copy, edit, delete, translate or report.
 *
 * onPickAttachment: () => Promise<file | null>, with a file as
 * client.upload() takes it (from expo-image-picker or a document picker).
 * language: show messages translated into this BCP 47 language, and offer
 * Translate.
 */
export function ConversationView({
  client,
  conversationId,
  pageSize,
  onPickAttachment,
  onOpenAttachment,
  onCopy,
  reactions = DEFAULT_REACTIONS,
  language,
  showNames,
  onForward,
  pins = true,
  style,
}) {
  const { theme: t, strings: s } = useChatUI();
  const chat = useChatConversation(client, conversationId, { pageSize });
  const me = client.user();
  const [menu, setMenu] = useState(null);
  const [editing, setEditing] = useState(null);
  const [replyTo, setReplyTo] = useState(null);
  const [pinned, setPinned] = useState([]);
  useEffect(() => {
    if (!pins || !client.pins) return undefined;
    let live = true;
    client.pins(conversationId).then((l) => live && setPinned(l), () => {});
    return () => {
      live = false;
    };
  }, [client, conversationId, pins]);
  // Pins and unpins seen on loaded messages (live events included) keep the bar current.
  useEffect(() => {
    if (!pins) return;
    setPinned((list) => {
      const by = new Map(list.map((x) => [x.seq, x]));
      for (const x of chat.messages) {
        if (x.pinned_at && !x.deleted_at) by.set(x.seq, x);
        else by.delete(x.seq);
      }
      return [...by.values()].sort((a, b) => String(b.pinned_at).localeCompare(String(a.pinned_at)));
    });
  }, [chat.messages, pins]);
  const [notice, setNotice] = useState('');
  const lastRead = useRef(0);
  const rows = useMemo(() => messageRows(chat.messages, { strings: s }), [chat.messages, s]);
  const group = showNames ?? (chat.conversation?.members?.length ?? 0) > 2;
  // The newest message of mine that someone else has read.
  const seenSeq = useMemo(() => {
    for (let i = chat.messages.length - 1; i >= 0; i--) {
      const m = chat.messages[i];
      if (m.sender === me && !m.deleted_at) return chat.readBy(m.seq).length ? m.seq : 0;
    }
    return 0;
  }, [chat.messages, chat.reads, me]);

  useEffect(() => {
    const last = chat.messages[chat.messages.length - 1]?.seq ?? 0;
    if (last > lastRead.current && !chat.loading) {
      lastRead.current = last;
      chat.markRead().catch(() => {});
    }
  }, [chat.messages, chat.loading]);

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(''), 3000);
    return () => clearTimeout(id);
  }, [notice]);

  const send = async (text) => {
    if (editing) {
      await chat.edit(editing.seq, text);
      setEditing(null);
      return;
    }
    if (replyTo) {
      await chat.send({ text, reply_to: replyTo.seq });
      setReplyTo(null);
      return;
    }
    await chat.send(text);
  };
  const pick = onPickAttachment
    ? async () => {
        const file = await onPickAttachment();
        if (!file) return;
        const att = await client.upload(conversationId, file);
        await chat.send({ attachments: [{ id: att.id, name: att.name, content_type: att.content_type }] });
      }
    : undefined;

  const m = menu;
  const close = () => setMenu(null);
  const actions = m
    ? [
        { label: s.reply, onPress: () => { setEditing(null); setReplyTo(m); close(); } },
        onCopy && messageText(m) ? { label: s.copy, onPress: () => { onCopy(messageText(m)); close(); } } : null,
        onForward ? { label: s.forward, onPress: () => { onForward(m); close(); } } : null,
        pins ? { label: m.pinned_at ? s.unpin : s.pin, onPress: () => { chat.pin(m.seq, !m.pinned_at).catch(() => {}); close(); } } : null,
        m.sender === me ? { label: s.edit, onPress: () => { setReplyTo(null); setEditing(m); close(); } } : null,
        language && m.language !== language && !m.translations?.[language]
          ? { label: s.translate, onPress: () => { chat.translate(m.seq, language).catch(() => {}); close(); } }
          : null,
        m.sender !== me ? { label: s.report, onPress: () => { client.report(conversationId, m.seq).then(() => setNotice(s.reported), () => {}); close(); } } : null,
        m.sender === me ? { label: s.delete, danger: true, onPress: () => { chat.remove(m.seq).catch(() => {}); close(); } } : null,
      ].filter(Boolean)
    : [];

  const renderItem = ({ item: r }) => {
    if (r.type === 'day') {
      return h(View, { style: styles.day }, h(Text, { style: [styles.small, { color: t.mutedText, backgroundColor: t.surface, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10, overflow: 'hidden' }] }, r.label));
    }
    if (r.type === 'system') {
      return h(View, { style: styles.day }, h(Text, { style: [styles.small, { color: t.mutedText, textAlign: 'center', paddingHorizontal: 24 }] }, messageText(r.message, language)));
    }
    const mine = r.message.sender === me;
    return h(Bubble, {
      message: r.message,
      mine,
      first: r.first,
      last: r.last,
      seen: mine && r.message.seq === seenSeq,
      me,
      language,
      showName: group,
      onLongPress: () => setMenu(r.message),
      onReact: (e) => chat.toggleReaction(r.message.seq, e).catch(() => {}),
      onOpenAttachment,
    });
  };

  if (chat.loading && !chat.messages.length) return h(Center, { theme: t }, h(ActivityIndicator, { color: t.accent }));
  if (chat.error && !chat.messages.length && !chat.closed) {
    return h(
      Center,
      { theme: t },
      h(Text, { style: { color: t.mutedText, marginBottom: 12 } }, s.loadError),
      h(Pressable, { onPress: () => chat.refresh(), accessibilityRole: 'button' }, h(Text, { style: { color: t.accent, fontWeight: '600' } }, s.retry)),
    );
  }
  const top = pinned[0];
  return h(
    View,
    { style: [{ flex: 1, backgroundColor: t.background }, style] },
    top
      ? h(
          Pressable,
          { onLongPress: () => setMenu(top), style: [styles.pinBar, { backgroundColor: t.surface, borderBottomColor: t.border }], testID: 'chat-pinned', accessibilityRole: 'summary' },
          h(Text, { style: { fontSize: 14 } }, '📌'),
          h(
            View,
            { style: { flex: 1, marginLeft: 8 } },
            h(Text, { style: [styles.small, { color: t.accent, fontWeight: '600' }] }, pinned.length > 1 ? `${s.pinned} (${pinned.length})` : s.pinned),
            h(Text, { style: { color: t.text, fontSize: 13 }, numberOfLines: 1 }, messageText(top) || s.attachment),
          ),
        )
      : null,
    h(FlatList, {
      inverted: true,
      data: rows,
      keyExtractor: (r) => r.key,
      renderItem,
      contentContainerStyle: { paddingHorizontal: 12, paddingVertical: 8, flexGrow: rows.length ? undefined : 1 },
      onEndReached: () => chat.hasOlder && chat.loadOlder(),
      onEndReachedThreshold: 0.3,
      ListFooterComponent: chat.loadingOlder ? h(ActivityIndicator, { style: { margin: 12 }, color: t.accent }) : null,
      ListEmptyComponent: h(View, { style: [styles.center, { flex: 1, transform: [{ scaleY: -1 }] }] }, h(Text, { style: { color: t.mutedText } }, s.noMessages)),
      keyboardShouldPersistTaps: 'handled',
    }),
    h(TypingIndicator, { users: chat.typingUsers }),
    notice ? h(Text, { style: [styles.small, { color: t.mutedText, textAlign: 'center', padding: 6 }] }, notice) : null,
    chat.closed
      ? h(View, { style: [styles.closed, { borderTopColor: t.border }] }, h(Text, { style: { color: t.mutedText } }, s.closed))
      : h(Composer, { onSend: send, onTyping: chat.typing, onPickAttachment: pick, editing, onCancelEdit: () => setEditing(null), replyTo, onCancelReply: () => setReplyTo(null) }),
    h(ActionSheet, {
      visible: !!m,
      onClose: close,
      reactions,
      onReact: (e) => {
        chat.toggleReaction(m.seq, e).catch(() => {});
        close();
      },
      actions,
    }),
  );
}

/** A search field and the matching messages of one conversation. */
export function MessageSearch({ client, conversationId, onSelect, style }) {
  const { theme: t, strings: s, displayName } = useChatUI();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    const v = q.trim();
    if (!v) return setHits(null);
    setBusy(true);
    try {
      setHits((await client.search(conversationId, v)).messages ?? []);
    } catch {
      setHits([]);
    } finally {
      setBusy(false);
    }
  };
  return h(
    View,
    { style: [{ flex: 1, backgroundColor: t.background }, style] },
    h(TextInput, {
      value: q,
      onChangeText: setQ,
      onSubmitEditing: run,
      returnKeyType: 'search',
      placeholder: s.searchPlaceholder,
      placeholderTextColor: t.mutedText,
      accessibilityLabel: s.search,
      style: [styles.input, { flex: 0, margin: 12, color: t.text, backgroundColor: t.surface, fontSize: t.fontSize }],
      testID: 'chat-search',
    }),
    busy ? h(ActivityIndicator, { color: t.accent }) : null,
    hits && !hits.length ? h(Text, { style: { color: t.mutedText, textAlign: 'center', padding: 16 } }, s.noResults) : null,
    h(FlatList, {
      data: hits ?? [],
      keyExtractor: (m) => String(m.seq),
      renderItem: ({ item: m }) =>
        h(
          Pressable,
          { onPress: () => onSelect?.(m), style: ({ pressed }) => [styles.row, { borderBottomColor: t.border }, pressed && { backgroundColor: t.surface }] },
          h(
            View,
            { style: styles.rowBody },
            h(View, { style: styles.rowTop }, h(Text, { style: [styles.rowTitle, { color: t.text, fontWeight: '600', fontSize: 14 }], numberOfLines: 1 }, m.name ?? displayName(m.sender ?? '')), h(Text, { style: [styles.small, { color: t.mutedText }] }, clock(m.created_at))),
            h(Text, { style: [styles.preview, { color: t.mutedText }], numberOfLines: 2 }, messageText(m)),
          ),
        ),
    }),
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  rowBody: { flex: 1, marginLeft: 12 },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowTitle: { flex: 1, fontSize: 16, marginRight: 8 },
  preview: { flex: 1, fontSize: 14, marginTop: 2, marginRight: 8 },
  small: { fontSize: 12 },
  badge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 12, fontWeight: '700' },
  msgRow: { flexDirection: 'row', alignItems: 'flex-end' },
  bubble: { paddingHorizontal: 12, paddingVertical: 8 },
  meta: { fontSize: 11, marginTop: 2, alignSelf: 'flex-end' },
  image: { width: 220, height: 160, borderRadius: 12, marginBottom: 4 },
  file: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, marginBottom: 4 },
  reactions: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 2 },
  chip: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 2, marginRight: 4, marginTop: 2 },
  day: { alignItems: 'center', marginVertical: 10 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingBottom: 24 },
  reactionPicker: { flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  reactionButton: { padding: 6 },
  action: { paddingHorizontal: 20, paddingVertical: 14 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', padding: 8 },
  input: { flex: 1, minHeight: 40, maxHeight: 120, borderRadius: 20, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10, marginHorizontal: 6 },
  roundButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  editBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 6 },
  closed: { padding: 16, alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth },
  quote: { borderLeftWidth: 3, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, marginBottom: 4 },
  link: { flexDirection: 'row', borderWidth: 1, borderRadius: 10, padding: 8, marginTop: 6, maxWidth: 280 },
  linkImage: { width: 48, height: 48, borderRadius: 6, marginRight: 8 },
  pinBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
});
