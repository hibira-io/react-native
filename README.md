# @hibira-io/react-native

[![npm](https://img.shields.io/npm/v/@hibira-io/react-native)](https://www.npmjs.com/package/@hibira-io/react-native)
[![ci](https://github.com/hibira-io/react-native/actions/workflows/ci.yml/badge.svg)](https://github.com/hibira-io/react-native/actions/workflows/ci.yml)

React Native and Expo hooks for [Hibira](https://hibira.io), or any
Pusher-compatible server, plus push notifications through Hibira Push.

- **Channels**: the hooks of [@hibira-io/react](https://github.com/hibira-io/react)
  (`useEvent`, `usePresence`, `useTrigger`, `useStream`...) on the React
  Native build of pusher-js.
- **Background aware**: the connection closes in the background (after 30 s on iOS, at once on Android)
  and opens again when the app returns, so a phone in a pocket does not hold
  one of your plan's connections.
- **Payloads of any size**: `triggerChunked()` and `useChunkedTrigger()` split
  what does not fit in one message (Free plans allow 4 KB) and
  `useChunkedEvent()` puts it back together.
- **Push notifications**: registers the device's FCM / APNs token with Hibira
  Push (Beams-compatible) from `expo-notifications`, or from any other source
  of the native token. Interests, users and token refresh included.
- **Chat**: a client for the Hibira Chat API and a ready-made chat UI kit
  (conversation list, conversation view, composer), themable, 7 languages.
- Plain ESM with TypeScript types. Expo SDK 50+ and bare React Native 0.70+.

## Install

```sh
npx expo install @hibira-io/react-native pusher-js @react-native-community/netinfo
# for push notifications:
npx expo install expo-notifications @react-native-async-storage/async-storage
```

In a bare React Native app use `npm install` with the same packages, then
`npx pod-install`.

## Setup

Wrap your app once. The app key is in the Hibira portal; it is public.

```jsx
import { HibiraProvider } from '@hibira-io/react-native';

export default function App() {
  return (
    <HibiraProvider
      appKey={process.env.EXPO_PUBLIC_HIBIRA_KEY}
      options={{
        channelAuthorization: {
          endpoint: 'https://api.example.com/hibira/auth',
          transport: 'ajax',
          headersProvider: () => ({ Authorization: `Bearer ${session.token}` }),
        },
      }}
    >
      <Home />
    </HibiraProvider>
  );
}
```

`options` are [pusher-js options](https://github.com/pusher/pusher-js#configuration)
merged over the Hibira defaults (`wsHost: 'ws.hibira.io'`, TLS). For a server
on your computer, set `wsHost` to its LAN address (not `localhost`, which is
the phone itself), `wsPort` and `forceTLS: false`.

| Prop | Default | |
| --- | --- | --- |
| `appKey` | | app key from the portal |
| `options` | | pusher-js options |
| `client` | | an existing pusher-js client to use instead |
| `backgroundTimeout` | `30000` | ms in the background before the connection closes; `null` keeps it open. Android pauses JS timers in the background, so there the connection closes as soon as the app leaves the foreground |

Subscriptions survive the background: they are made again when the
connection comes back. Events sent while the app was away are not replayed,
so refetch what matters when the app becomes active.

### Allowed origins

Apps on Hibira need nothing in their allowed origins for React Native.
React Native's WebSocket sends an Origin made from the socket URL (iOS
`https://ws.hibira.io`, Android `https://ws.hibira.io:443`); Hibira knows
that Origin as a native app's and does not apply the allowlist to it. A
self-hosted pusher-server older than v0.2.26 does not, so there add both
to the app's allowed origins (or upgrade).

### Encrypted channels

`private-encrypted-` channels work as they are: the React Native build of
pusher-js includes encryption. Your backend encrypts each event with its
encryption master key (`encryptionMasterKeyBase64` in the `pusher` package)
and returns the channel's key from the auth endpoint; Hibira relays
ciphertext it cannot decrypt. Client events are not allowed on encrypted
channels.

## Hooks

```jsx
import { useEvent, usePresence, useTrigger, useConnectionState, useStream } from '@hibira-io/react-native';

function Orders() {
  const [orders, setOrders] = useState([]);
  useEvent('orders', 'order.created', (order) => setOrders((list) => [order, ...list]));
  return <OrderList orders={orders} />;
}

function Room({ id }) {
  const { others, count } = usePresence(`presence-room-${id}`);
  const trigger = useTrigger(`presence-room-${id}`);
  return <TextInput onChangeText={() => trigger('client-typing', {})} />;
}
```

`usePusher`, `useChannel`, `useEvent`, `usePresence`, `useTrigger`,
`useConnectionState` and `useStream` behave exactly as in
[@hibira-io/react](https://github.com/hibira-io/react#hooks), including LLM
streaming with `streamToChannel()` (import it from
`@hibira-io/react-native/server`).

## Payloads bigger than one message

The Free plan allows 4 KB per message. Send bigger payloads in chunks from
your backend:

```js
import Pusher from 'pusher';
import { triggerChunked } from '@hibira-io/react-native/server';

await triggerChunked(pusher, 'catalogue', 'catalogue.updated', { items });
```

and receive them whole in the app:

```jsx
import { useChunkedEvent } from '@hibira-io/react-native';

useChunkedEvent('catalogue', 'catalogue.updated', (data) => setItems(data.items));
```

Client events work the same way, on private and presence channels with
client events turned on:

```jsx
const send = useChunkedTrigger('private-board-1');
await send('client-drawing', strokes); // true once every chunk is sent
```

A payload that fits is sent as one ordinary event, so other listeners
(`useEvent`, the web SDKs) still get small events as they are. A bigger one
becomes a run of events of at most 3500 bytes each (`maxBytes`), sent one
after another; client events go out 110 ms apart to stay inside the 10
client events per second a connection may send. Each chunk counts as one
message against the plan's daily messages, and payloads that would need more
than 100 chunks (`maxChunks`) are refused. Chunks that never complete (the
sender went away) are dropped after 30 s.

Other runtimes can use the same format from `@hibira-io/react-native/chunk`
(`chunkPayload`, `createChunkAssembler`), which has no React Native imports.

## Push notifications

Hibira Push delivers through FCM on Android and APNs on iOS, with a device
API compatible with Pusher Beams. In the portal, turn on Push notifications
for the app, upload your Firebase service account and APNs key, and copy the
instance ID.

```jsx
import { createExpoPush, useHibiraPush, TokenProvider } from '@hibira-io/react-native/expo';
import * as Application from 'expo-application';

const push = createExpoPush({
  instanceId: process.env.EXPO_PUBLIC_HIBIRA_PUSH_INSTANCE,
  bundleIdentifier: Application.applicationId, // iOS: the APNs topic
});

const tokenProvider = new TokenProvider({
  url: 'https://api.example.com/push-auth',
  headers: () => ({ Authorization: `Bearer ${session.token}` }),
});

function Notifications({ user }) {
  const { ready, error } = useHibiraPush(push, {
    interests: ['orders', `team-${user.teamId}`],
    userId: user.id,
    tokenProvider,
  });
  return ready ? null : <Text>{error?.message ?? 'Turning on notifications…'}</Text>;
}
```

`createExpoPush()` asks for notification permission on `start()`, registers
the device's native token (`getDevicePushTokenAsync()`, not an Expo push
token), keeps the device ID in AsyncStorage so a relaunch does not register
again, and sends a new token when the system changes it.
`useHibiraPush(push, options)` starts it while mounted (`enabled: false`
waits, for example until after onboarding), keeps the device's interests
equal to `interests`, and links `userId`.

Without the hook:

```js
await push.start();                     // → device ID
await push.addDeviceInterest('news');
await push.setDeviceInterests(['news', 'sale-jp']);
await push.getDeviceInterests();
await push.setUserId('user-1', tokenProvider);
await push.stop();                       // on sign out: deletes the device
await push.getRegistrationState();       // PERMISSION_DENIED, PERMISSION_GRANTED_REGISTERED...
```

Your backend's token endpoint answers `GET ?user_id=...` with
`{"token": "..."}`, made with `generateToken(userId)` of any Beams server SDK
and the instance's secret key, after checking the signed-in user is that
user. Publish with any Beams server SDK pointed at `https://api.hibira.io`.

Notes:

- Push needs a development build (`npx expo run:ios`, EAS Build), not
  Expo Go. Add `"plugins": ["expo-notifications"]` to `app.json`.
- Android: put the Firebase project's `google-services.json` in the app
  (`android.googleServicesFile` in `app.json`). On Android 13+ create a
  notification channel with `Notifications.setNotificationChannelAsync()`.
- iOS: debug builds get development APNs tokens; set the instance's APNs
  environment to Development while you test from Xcode.
- Showing notifications while the app is open is up to
  `Notifications.setNotificationHandler()`.

### Without Expo

`HibiraPush` from `@hibira-io/react-native/push` takes the token from
anywhere, for example `@react-native-firebase/messaging`:

```js
import messaging from '@react-native-firebase/messaging';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { HibiraPush } from '@hibira-io/react-native/push';

const push = new HibiraPush({
  instanceId: 'YOUR_INSTANCE_ID',
  storage: AsyncStorage,
  getToken: async () =>
    Platform.OS === 'ios'
      ? { platform: 'apns', token: await messaging().getAPNSToken() }
      : { platform: 'fcm', token: await messaging().getToken() },
});
messaging().onTokenRefresh((token) => push.updateToken(token));
```

Pass `endpoint` for a self-hosted server.

### Tags and in-app messages

Tags put devices into segments made in the portal (Push → Segments), for
sends and for in-app messages:

```js
await push.setTags({ plan: 'pro', city: 'taipei', trial: null }); // null deletes a key
```

A journey in the portal set to "When an event happens" starts when the app
reports that event:

```js
push.track('purchase'); // 1 to 64 letters, digits, _ . : -
```

In-app messages are the pop-ups and banners made in the portal (Push →
In-app messages) or through the API. `InAppMessages` loads the ones for this
device and `InAppMessageHost` shows them with React Native's own components
(modal, full screen, or a banner at the top or bottom), so it works in Expo
Go too:

```jsx
import { useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { InAppMessages, InAppMessageHost } from '@hibira-io/react-native/in-app';

const inApp = new InAppMessages({ push, storage: AsyncStorage, appVersion: '2.1.0' });

export default function App() {
  useEffect(() => inApp.start(), []);
  return (
    <>
      <Navigation />
      <InAppMessageHost messages={inApp} />
    </>
  );
}

// Messages set to "When an event happens":
inApp.trigger('checkout');
```

- `start()` begins a session now and each time the app comes back after 30
  minutes or more away: it reports the session (last active, language and
  app version for segments), loads the messages and shows the one set to
  "When the app opens". It returns a stop function.
- Each trigger shows one message: the highest priority one whose schedule
  and frequency allow it. How often each message was shown is kept in
  `storage`. `resetFrequency()` forgets it.
- Buttons open `https://` links and app deep links (never `javascript:`,
  `data:` or `file:`), set a tag, or close the message. Return `true` from
  `onAction({ message, button })` to handle a button yourself.
- Before the device is registered (or without push permission), pass
  `instanceId` instead of `push`: the app gets messages without an audience,
  in `locale`.
- Impressions, clicks and dismissals show on the message's report in the
  portal. `theme` and `dark` change the colors; `useInAppMessage(inApp)`
  gives you the current message if you'd rather draw it yourself (call
  `inApp.press(button)` and `inApp.dismiss()`).

中文摘要：`push.setTags()` 為裝置設定標籤，用來分眾（入口網站的 Push → 分眾）。`push.track('purchase')` 回報事件，讓裝置進入設成「發生某個事件時」的旅程。`@hibira-io/react-native/in-app` 顯示在入口網站或 API 建立的 App 內訊息：`InAppMessages` 依裝置的分眾與語言載入訊息，`InAppMessageHost` 用 React Native 內建元件顯示（對話框、全螢幕、上方或下方橫幅），Expo Go 也能用。`start()` 開始一個工作階段（離開 30 分鐘以上再回來算新的一次），會回報工作階段並顯示「開啟 App 時」的訊息；`trigger('事件')` 顯示「發生事件時」的訊息。每次只顯示一則：排程與頻率允許的訊息中優先順序最高的。按鈕可開 https 連結、App 深層連結、設定標籤或關閉；不安全的連結一律不開。

## Chat

`@hibira-io/react-native/chat` is a client for the
[Hibira Chat API](https://hibira.io/chat-api): conversations with stored
history, live messages, edits, reactions, typing, read receipts and
translations. Live events come from the provider's connection once the user
is signed in (`pusher.signin()`), so there is nothing else to wire.

Your backend gives the app two things, both signed with the app secret:

1. A **user token** for the HTTP calls: an HS256 JWT `{"sub": userId, "exp": ...}`
   (or one from the Chat API's `POST /apps/{app_id}/chat/tokens`).
2. A **user authentication endpoint** for `pusher.signin()`
   (`pusher.authenticateUser(socket_id, { id })` in the Node library), set as
   `userAuthentication: { endpoint }` in the provider's options.

```jsx
import { HibiraProvider, usePusher } from '@hibira-io/react-native';
import { useChatClient, useChatConversation, useChatConversations, messageText } from '@hibira-io/react-native/chat';

<HibiraProvider appKey="YOUR_APP_KEY" options={{ userAuthentication: { endpoint: 'https://api.example.com/pusher/user-auth' } }}>
  <Chat />
</HibiraProvider>;

function Chat() {
  const pusher = usePusher();
  useEffect(() => pusher?.signin(), [pusher]);
  const chat = useChatClient({ appId: 'YOUR_APP_ID', token: () => api.fetchChatToken() });
  const { conversations, unread } = useChatConversations(chat);
  // ...
}

function Room({ chat, id }) {
  const room = useChatConversation(chat, id);
  return (
    <FlatList
      data={room.messages}
      keyExtractor={(m) => String(m.seq)}
      renderItem={({ item }) => <Text>{item.deleted_at ? 'Message deleted' : messageText(item, myLanguage)}</Text>}
      onStartReached={room.loadOlder}
      onViewableItemsChanged={() => room.markRead()}
      ListFooterComponent={room.typingUsers.length ? <Text>{room.typingUsers.join(', ')} typing…</Text> : null}
    />
  );
  // In the composer: onChangeText={() => room.typing()} and room.send(text).
}
```

The conversation re-reads its newest messages each time the connection
comes back, so edits, deletes and reactions made while the app was in the
background show up. The client has every user route (`conversations`,
`messages`, `search`, `send`, `edit`, `remove`, `react`, `report`, `read`,
`typing`, `translate`, `setLanguage`, `upload` from a picker's `{ uri }`),
and `createConversationStore` / `createConversationListStore` work without
React. Set the user's language with `chat.setLanguage('ja')` and messages
from others arrive translated a moment later; `messageText(m, 'ja')` picks
the translation (translation needs a Chat add-on on the hosted service).

中文摘要：`@hibira-io/react-native/chat` 是 Hibira Chat API 的 React Native 用戶端。`useChatClient` 用 provider 的連線收 `chat.*` 即時事件（使用者需先 `pusher.signin()`），`useChatConversation` 提供單一對話的訊息、往前翻頁、輸入中、已讀與翻譯，重連後自動補齊；`useChatConversations` 提供含未讀數的對話列表。App 需要你的後端提供使用者 token（用 app secret 簽的 JWT）和使用者認證端點；建立對話、加成員仍由你的後端呼叫。

### Voice and video calls

`@hibira-io/react-native/calls` adds calls of up to 8 people to any
conversation, on top of [react-native-webrtc](https://github.com/react-native-webrtc/react-native-webrtc)
(`npm install react-native-webrtc`, or `npx expo install react-native-webrtc
@config-plugins/react-native-webrtc` in a development build). Hibira keeps
track of who is in the call and runs the media servers, so you need no media
server of your own. Calls are on for every app that uses the Chat API; change them on the app's
Chat API tab in the Hibira console, or with
`PUT https://hibira.io/api/v1/apps/{app_id}/chat/calls/settings` and an API token.

```jsx
import * as rtc from 'react-native-webrtc';
import { startCall, joinCall, useCall, useIncomingCall } from '@hibira-io/react-native/calls';

function Calls({ chat, pusher, me, conversationId }) {
  const [session, setSession] = useState(null);
  const ringing = useIncomingCall(pusher, me); // a call someone else started
  const { participants, remoteStreams, audioMuted } = useCall(session);

  if (ringing && !session) {
    return (
      <>
        <Button title="Answer" onPress={async () => setSession(await joinCall(chat, ringing.conversation_id, ringing.id, { pusher, rtc }))} />
        <Button title="Decline" onPress={() => chat.declineCall(ringing.conversation_id, ringing.id)} />
      </>
    );
  }
  if (!session) return <Button title="Video call" onPress={async () => setSession(await startCall(chat, conversationId, { pusher, rtc, video: true }))} />;
  return (
    <>
      {[...remoteStreams].map(([user, stream]) => <RTCView key={user} streamURL={stream.toURL()} style={{ flex: 1 }} />)}
      <Button title={audioMuted ? 'Unmute' : 'Mute'} onPress={() => session.setMuted(!audioMuted)} />
      <Button title="Hang up" onPress={() => session.leave().then(() => setSession(null))} />
    </>
  );
}
```

The call rings every other member (with a push notification when the app is
closed) for 60 seconds. Members join and leave as they like; the call ends
when fewer than two are left, and a system message with its length is added
to the conversation. Each plan includes a number of call minutes a month,
counted per participant.

中文摘要：`@hibira-io/react-native/calls` 讓對話直接通話（語音或視訊，最多 8 人），搭配 react-native-webrtc。`startCall` 發起、`joinCall` 加入、`useIncomingCall` 取得別人打來的電話、`useCall` 取得參與者與對方的影音串流；媒體伺服器由 Hibira 負責，通話預設開啟，可在 Hibira 主控台該 App 的 Chat API 分頁調整，或用 API 權杖呼叫 `PUT /api/v1/apps/{app_id}/chat/calls/settings`。每個方案每月含一定的通話分鐘數（以每位參與者計）。

## Waiting room

Queue inside the app before calling an API that a
[Hibira waiting room](https://hibira.io/guides/waiting-room) protects (a
ticket drop, a launch). When it's the app's turn you get a pass; send it as
the room's cookie and every Hibira waiting room gate lets the request
through (the edge templates and the framework middlewares read
`hibira_wr_<room>`).

```tsx
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useWaitingRoom } from '@hibira-io/react-native/waiting-room';

function Drop() {
  const wr = useWaitingRoom({ key: 'APP_KEY', room: 'presale', storage: AsyncStorage });
  if (wr.phase === 'waiting') return <Text>{wr.position} in line, about {Math.ceil(wr.etaMinutes ?? 0)} min</Text>;
  if (wr.phase === 'closed') return <Text>Sold out</Text>;
  if (wr.phase !== 'turn') return <ActivityIndicator />;
  return <Checkout onBuy={() => fetch('https://api.example.com/drop/buy', { method: 'POST', headers: wr.headers })} />;
}
```

`phase` is `joining`, `waiting`, `draw` (a start-time draw hasn't dealt
places yet), `turn`, `closed` or `error` (`wr.error.code`). With
`storage`, the app keeps its place after a restart. Outside React,
`createWaitingRoom(options)` returns a store with `subscribe`, `getState`
and `leave`.

**Access codes.** Pass `code` (a shared code or an invite your server
signed with `signInvite` from `@hibira-io/waiting-room/server`) to skip the
line or to join an invite-only room. A code that skips the line goes
straight to `turn` with `priority: true`. In an invite-only room a refused
code ends in `error` with `code_required`, `bad_code`, `code_expired` or
`code_used_up`. For one-place-per-customer rooms, pass the `user` token your
server signs.

## Live Chat in your app

Your [Hibira Live Chat](https://hibira.io/live-chat) support chat, full
screen inside the app: the same AI assistant, team inbox, business hours,
help articles, photos and files, and look as the website widget.
Conversations carry on between launches. Needs
[`react-native-webview`](https://github.com/react-native-webview/react-native-webview)
(`npx expo install react-native-webview` in Expo).

1. In Live Chat › Mobile apps, add the app's iOS bundle ID and Android
   package name (`com.example.shop`). Each counts as one site of your plan.
2. Render `LiveChat` full screen:

```tsx
import { Modal } from 'react-native';
import { LiveChat } from '@hibira-io/react-native/live-chat';

<Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
  <LiveChat
    workspace="ws_..."
    appId="com.example.shop"
    screen="orders"
    onClose={() => setOpen(false)}
    onEvent={(e) => e.type === 'message' && console.log(e.name, e.text)}
  />
</Modal>
```

Options: `user` (`{ id, hash, name, email }` for a signed-in user; `hash` is
HMAC-SHA256 of the ID with the workspace's identity secret, made on your
server), `name` and `email` for a guest, `screen` (the team sees
`app://<app ID>/<screen>`), `topic: 'sales'`, `language`, `color`. Links in
messages open in the browser. Guide:
[hibira.io/guides/live-chat-mobile](https://hibira.io/guides/live-chat-mobile).

中文摘要：`LiveChat` 元件在 App 內以全螢幕顯示 Hibira Live Chat（需要 react-native-webview）。先在 Live Chat › Mobile apps 加入 App 的 bundle ID / package name，每個算方案裡的一個網站；已登入使用者可帶 `user`，hash 由你的伺服器產生。

## Chat UI kit

`@hibira-io/react-native/chat-ui` puts ready-made chat screens on top of the
client above, built only from React Native's own components (no extra
native modules, works in Expo Go):

- **`ConversationList`**: the user's conversations, latest first, with
  avatar, title, last-message preview, time and unread badge; live, with
  pull to refresh and paging.
- **`ConversationView`**: one conversation, ready to drop into a screen:
  message bubbles grouped by sender, day separators, older messages as the
  user scrolls up, "Seen" under your last read message, typing indicator,
  reaction chips, images and files, edited/deleted states, quotes of
  replies, link preview cards, "Forwarded from" marks, a pinned bar on top,
  and a long-press menu to react, reply, copy, forward, pin, edit, delete,
  translate or report.
- **`MessageSearch`**: a search field and the matching messages of a
  conversation (`onSelect` gets the tapped one).
- **`Composer`**, **`TypingIndicator`**, **`Avatar`** on their own for
  custom layouts.
- **Themes and languages**: `lightTheme` / `darkTheme` or your own colours,
  built-in strings in English, 繁體中文, 简体中文, 日本語, 한국어, ไทย and
  Tiếng Việt, each overridable.

Using an AI coding assistant? Add the [Hibira MCP server](https://hibira.io/mcp-server)
and ask: *"Add a chat tab with Hibira's React Native chat UI kit, with a
user-token endpoint on my server."* It sets up the app and reads the
integration guide for you.

```jsx
import { ChatUIProvider, ConversationList, ConversationView, darkTheme } from '@hibira-io/react-native/chat-ui';
import { useChatClient } from '@hibira-io/react-native/chat';
import * as ImagePicker from 'expo-image-picker';
import * as Clipboard from 'expo-clipboard';

function ChatTab({ navigation }) {
  const chat = useChatClient({ appId: 'YOUR_APP_ID', tokenUrl: 'https://api.example.com/chat-token' });
  const scheme = useColorScheme();
  return (
    <ChatUIProvider theme={scheme === 'dark' ? darkTheme : undefined} locale="zh-TW" displayName={(id) => users[id]?.name ?? id}>
      <ConversationList client={chat} onSelect={(c) => navigation.navigate('Room', { id: c.id })} />
    </ChatUIProvider>
  );
}

function Room({ route }) {
  const chat = useChatClient({ appId: 'YOUR_APP_ID', tokenUrl: 'https://api.example.com/chat-token' });
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ConversationView
        client={chat}
        conversationId={route.params.id}
        onCopy={Clipboard.setStringAsync}
        onPickAttachment={async () => {
          const r = await ImagePicker.launchImageLibraryAsync();
          return r.canceled ? null : { uri: r.assets[0].uri, name: r.assets[0].fileName, type: r.assets[0].mimeType };
        }}
      />
    </KeyboardAvoidingView>
  );
}
```

Pass `theme={{ accent: '#e5484d', radius: 12 }}` to restyle, `strings={{ placeholder: 'Ask us anything' }}`
to reword, and `avatarUrl={(id) => users[id]?.photo}` for pictures. The list asks the
server for each conversation's last message (`include=last_message`); set
`previews={false}` to skip it. Every piece is exported, so you can keep the
list and write your own bubbles, or the other way round.

Replies, pins and forwards: Reply in the long-press menu shows a "Replying
to" bar and sends `reply_to`; Pin/Unpin pins for everyone (the newest pin
shows on top; `pins={false}` hides both). Forward appears when you pass
`onForward={(m) => ...}`: let the user pick a conversation, then call
`chat.forward(targetId, conversationId, m.seq)`. On the client:
`send(id, { text, reply_to, mentions, link_preview })`, `pin()`, `unpin()`,
`pins()`, `forward()`; messages carry `reply_to`, `mentions`, `pinned_at`,
`forwarded` and `links` (link previews).

中文摘要：`@hibira-io/react-native/chat-ui` 是現成的聊天畫面元件：`ConversationList`（對話列表，含最後一則訊息預覽、時間、未讀數）與 `ConversationView`（訊息泡泡、日期分隔、往上捲載入更早訊息、已讀、輸入中、表情回應、圖片與檔案、長按選單可回應／複製／編輯／刪除／翻譯／檢舉）。只用 React Native 內建元件，Expo Go 可用；支援淺色／深色主題與 7 種語言字串，皆可自訂。0.5.0 新增引用回覆、釘選（上方顯示釘選列）、轉傳（`onForward`）、連結預覽卡片、`MessageSearch` 訊息搜尋；用戶端新增 `reply_to`、`mentions`、`pin()`／`unpin()`／`pins()`、`forward()`。

## Example

[`example/`](example) is an Expo app with a live order feed, presence, a
chunked catalogue and push notifications.

## Development

```sh
npm install
npm test            # unit tests, React Native stubbed
npm run typecheck
npm run test:e2e    # against a running server, see test/e2e/sdk.e2e.mjs
```

The `android` workflow builds `e2e/android` as a release APK and runs it on an
Android emulator, driven from the host by `e2e/android/backend.mjs`. It checks
the connection, chunked events both ways under a 4 KB limit, presence, the
background disconnect and reconnect, and push registration. Each run goes
against soketi first, and also against ws.hibira.io when these repository
secrets are set:

| Secret | For |
| --- | --- |
| `HIBIRA_E2E_APP_ID`, `HIBIRA_E2E_KEY`, `HIBIRA_E2E_SECRET` | a Free app with client events on (native Origin, 4 KB limit) |
| `HIBIRA_E2E_PUSH_INSTANCE`, `HIBIRA_E2E_PUSH_SECRET` | a Hibira Push instance: registration, interests, delete |
| `GOOGLE_SERVICES_JSON` | Firebase config for package `io.hibira.e2e`, with that project's service account uploaded to the push instance: real FCM delivery |

## Licence

MIT

等候室（`@hibira-io/react-native/waiting-room`）：App 內排隊，輪到時拿到 pass，用 `wr.headers`（`hibira_wr_<room>` cookie）呼叫受保護的 API，所有 Hibira 等候室閘道都認得。可帶 `code`（存取碼或伺服器簽的邀請）直接入場或加入僅限受邀的隊伍，`storage` 傳 AsyncStorage 可在重開 App 後保留位置。
