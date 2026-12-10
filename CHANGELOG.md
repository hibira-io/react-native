# Changelog

## Unreleased

- Chat: replies, mentions, pins, forwards and link previews (Hibira Chat
  API). `send()` takes `reply_to`, `mentions`, `forward` and `link_preview`;
  the client gains `pin()`, `unpin()`, `pins()` and `forward()`, the
  conversation `pin(seq, on)`. Chat UI kit: quotes in bubbles, a "Replying
  to" bar, link preview cards, "Forwarded from" marks, a pinned bar, Reply /
  Pin / Unpin / Forward (`onForward`) in the long-press menu, and
  `MessageSearch`. New strings in all seven languages.
- `@hibira-io/react-native/in-app`: in-app messages from Hibira Push.
  `InAppMessages` loads the messages for the device (or, before it is
  registered, those without an audience), starts a session on launch and after
  30 minutes away, and shows one message per trigger by priority, schedule and
  frequency (kept in AsyncStorage). `InAppMessageHost` draws modal, full-screen
  and banner messages with React Native components; buttons open https and
  deep links, set tags or close. Impressions, clicks and dismissals are reported.
- `@hibira-io/react-native/push`: `setTags()` for segments and
  `reportSession()` (used by in-app messages).
- `@hibira-io/react-native/push`: `track(name)` reports an event that can
  start a journey.

## 0.4.0

- `@hibira-io/react-native/calls`: voice and video calls in Chat API
  conversations with react-native-webrtc: `startCall`, `joinCall`,
  `useCall`, `useIncomingCall` and `onCallEvents`. The chat client gains the
  call routes (`startCall`, `activeCall`, `joinCall`, `declineCall`,
  `leaveCall`, ...), and `chat.call` joins `CHAT_EVENTS`.
- `@hibira-io/react-native/live-chat`: `LiveChat` shows a Hibira Live Chat workspace's chat full screen in a `react-native-webview` (optional peer dependency), with verified users, guest name and email, the screen that opened it, topic, language and colour; `onEvent` / `onClose`; links open in the browser. `liveChatURL()`, `parseLiveChatEvent()` and `staysInChat()` for your own web view.
- `@hibira-io/react-native/waiting-room`: queue inside the app for a Hibira waiting room. `useWaitingRoom()` / `createWaitingRoom()` follow the line live (edge socket, polling fallback), keep the ticket in AsyncStorage, take the pass when it's the app's turn, and `waitingRoomHeaders()` sends it to your API as the room's cookie. Access codes and signed invites (`code`) skip the line or open invite-only rooms.
- `@hibira-io/react-native/chat-ui`: a ready-made chat UI kit on top of the
  chat client. `ConversationList` (previews, times, unread badges) and
  `ConversationView` (grouped bubbles, day separators, history paging, Seen,
  typing, reactions, images and files, edit/delete/translate/report from a
  long press), plus `Composer`, `TypingIndicator` and `Avatar`. Light and
  dark themes, strings in 7 languages. React Native components only.
- `@hibira-io/react-native/chat`: `conversations({ include: 'last_message' })`
  and `previews: true` on the list store / `useChatConversations` keep each
  conversation's last message live (needs the server's `include=last_message`).

## 0.3.0

- `@hibira-io/react-native/push`: the default endpoint is now
  `https://api.hibira.io`, Hibira's API host. `https://ws.hibira.io` keeps
  working, so existing apps need no change.

## 0.2.0

- `@hibira-io/react-native/chat`: a client for the Hibira Chat API's user
  routes (including translations and the user's language), live `chat.*`
  events from a signed-in pusher-js client, and `useChatConversation` /
  `useChatConversations` (with `createConversationStore` /
  `createConversationListStore` for use without React): history paging,
  typing, read receipts, unread counts and catch-up after reconnects.

## 0.1.1

- Fix: `HibiraProvider` with `appKey` crashed on React Native with
  "Object cannot be used as a constructor". pusher-js's React Native build
  has no default export, so the provider now makes the client itself.
- Fix: on Android the connection stayed open in the background, because
  Android pauses JS timers there and the 30 s timer never fired. It now closes
  as soon as the app leaves the foreground on Android. On any platform,
  coming back after `backgroundTimeout` opens a fresh connection.
- CI runs the SDK on an Android emulator (`e2e/android`).

## 0.1.0

First release: `HibiraProvider` with background handling, the hooks of
`@hibira-io/react`, chunked payloads (`triggerChunked`, `useChunkedTrigger`,
`useChunkedEvent`) for the 4 KB Free plan limit, and Hibira Push
(`HibiraPush`, `createExpoPush`, `useHibiraPush`).
