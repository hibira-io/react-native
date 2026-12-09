// Compiled with tsc --noEmit only: checks the .d.ts files fit together.
import {
  HibiraProvider,
  useChannel,
  useChunkedEvent,
  useChunkedTrigger,
  useConnectionState,
  useEvent,
  usePresence,
  useStream,
  chunkPayload,
  createChunkAssembler,
  type ConnectionState,
} from '@hibira-io/react-native';
import { HibiraPush, TokenProvider, useHibiraPush, RegistrationState, type RegistrationStateValue } from '@hibira-io/react-native/push';
import { createExpoPush } from '@hibira-io/react-native/expo';
import { streamToChannel, triggerChunked } from '@hibira-io/react-native/server';

const push = createExpoPush({ instanceId: 'x', bundleIdentifier: 'io.hibira.demo' });
const manual = new HibiraPush({ instanceId: 'x', getToken: async () => ({ platform: 'fcm', token: 't' }) });
const provider = new TokenProvider({ url: 'https://app/push-auth', headers: () => ({ Authorization: 'Bearer x' }) });

function Screen() {
  const state: ConnectionState = useConnectionState();
  const channel = useChannel('orders');
  useEvent<{ id: number }>(channel, 'created', (o) => o.id.toFixed());
  useChunkedEvent<{ rows: number[] }>('private-sync', 'client-rows', (d, meta) => d.rows.length + (meta?.user_id ?? ''));
  const send = useChunkedTrigger('private-sync', { interval: 120 });
  const { count } = usePresence<{ name: string }>('presence-room');
  const { text } = useStream('private-ai');
  const { ready, error } = useHibiraPush(push, { interests: ['news'], userId: 'u1', tokenProvider: provider });
  send('client-rows', { rows: [1] }).then((ok: boolean) => ok);
  return `${state}${count}${text}${ready}${error?.message}` as unknown as null;
}

export const app = (
  <HibiraProvider appKey="key" backgroundTimeout={null} options={{ wsHost: 'localhost' }}>
    <Screen />
  </HibiraProvider>
);

async function server(pusher: { trigger(c: string, e: string, d: any, p?: { socket_id?: string }): Promise<any> }) {
  const n: number = await triggerChunked(pusher, 'private-sync', 'rows', { big: true }, { socketId: '1.2' });
  await streamToChannel(pusher, 'private-ai', ['a', 'b']);
  const s: RegistrationStateValue = await manual.getRegistrationState();
  return n + s + RegistrationState.PERMISSION_DENIED + chunkPayload({}).length + createChunkAssembler().pending;
}
void server;

import {
  createChatClient,
  messageText,
  useChatClient,
  useChatConversation,
  useChatConversations,
  type ChatMessage,
} from '@hibira-io/react-native/chat';

const chat = createChatClient({ appId: 'a', token: async () => 'jwt' });
chat.on((event, data) => event + data);

function ChatScreen() {
  const client = useChatClient({ appId: 'a', tokenUrl: 'https://app/chat-token' });
  const room = useChatConversation(client, 'trip-1');
  const list = useChatConversations(chat);
  const first: ChatMessage | undefined = room.messages[0];
  room.typing();
  void room.send({ text: 'hi', metadata: { reply_to: 1 } });
  void room.loadOlder();
  return [messageText(first, 'ja'), room.typingUsers.join(','), list.unread.toFixed(), room.hasOlder];
}
void ChatScreen;

import { joinCall, startCall, useCall, useIncomingCall, type CallSession } from '@hibira-io/react-native/calls';

async function callTypes(pusher: unknown) {
  const s: CallSession = await startCall(chat, 'trip', { video: true, pusher });
  const again = await joinCall(chat, 'trip', s.callId, { rtc: { RTCPeerConnection: class {} } });
  await again.setMuted(true);
  const active = await chat.activeCall('trip');
  return active?.participants.length ?? 0;
}
function CallScreen({ session, pusher }: { session: CallSession; pusher: unknown }) {
  const view = useCall(session);
  const ringing = useIncomingCall(pusher, 'bob');
  return view.participants.length + (ringing ? 1 : 0) + view.remoteStreams.size;
}
void callTypes;
void CallScreen;
import { createWaitingRoom, useWaitingRoom, waitingRoomHeaders } from '../waiting-room.js';
export function WaitingRoomTypes() {
  const wr = useWaitingRoom({ key: 'k', room: 'drop', code: 'PRESS2026' });
  const headers: Record<string, string> = wr.phase === 'turn' ? wr.headers : waitingRoomHeaders('drop', null);
  const store = createWaitingRoom({ key: 'k', room: 'drop' });
  const pos: number = store.getState().position;
  return [headers, pos];
}

// Chat UI kit.
import { ChatUIProvider, ConversationList, ConversationView, darkTheme, chatUIStrings, type ChatTheme } from '@hibira-io/react-native/chat-ui';

const uiClient = createChatClient({ appId: 'a', tokenUrl: '/token' });
const theme: Partial<ChatTheme> = { ...darkTheme, accent: '#e5484d' };
export function ChatScreens() {
  return (
    <ChatUIProvider theme={theme} locale="zh-TW" displayName={(id) => id.toUpperCase()} strings={{ send: chatUIStrings('ja').send }}>
      <ConversationList client={uiClient} onSelect={(c) => c.last_message?.text} />
      <ConversationView client={uiClient} conversationId="c" language="ja" onPickAttachment={async () => ({ uri: 'file:///a.png' })} onCopy={(t) => t.length} />
    </ChatUIProvider>
  );
}

// In-app messages
import { InAppMessageHost, InAppMessages, useInAppMessage, type InAppMessage } from '@hibira-io/react-native/in-app';
const inApp = new InAppMessages({ push: manual, onAction: ({ button }) => button.action === 'deeplink' });
const stopInApp: () => void = inApp.start();
void inApp.trigger('checkout');
void manual.setTags({ plan: 'pro', trial: null });
void manual.track('purchase');
void manual.reportSession({ appVersion: '1.0.0' });
function InAppRoot() {
  const m: InAppMessage | null = useInAppMessage(inApp);
  return <InAppMessageHost messages={inApp} dark={m?.content.layout === 'fullscreen'} theme={{ accent: '#e11d48' }} />;
}
void stopInApp;
void InAppRoot;

import { LiveChat, liveChatURL, parseLiveChatEvent, type LiveChatEvent } from '@hibira-io/react-native/live-chat';

export function LiveChatScreen({ close }: { close: () => void }) {
  const url: string = liveChatURL({ workspace: 'ws_x', appId: 'com.example.shop', user: { id: 'u1', hash: 'h' } });
  const e: LiveChatEvent | null = parseLiveChatEvent('{}');
  return (
    <LiveChat
      workspace="ws_x"
      appId="com.example.shop"
      screen={url + (e?.type ?? '')}
      topic="sales"
      onClose={close}
      onEvent={(ev) => (ev.type === 'message' ? ev.text.length : 0)}
      style={{ flex: 1 }}
    />
  );
}
