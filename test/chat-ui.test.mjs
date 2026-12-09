import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import TestRenderer from 'react-test-renderer';
import { createChatClient, createConversationListStore } from '../chat.js';
import {
  CHAT_UI_STRINGS,
  ChatUIProvider,
  ConversationList,
  ConversationView,
  chatUIStrings,
  conversationTitle,
  formatListTime,
  initials,
  messageRows,
  previewText,
} from '../chat-ui.js';

const { act, createElement: h } = React;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const b64 = (s) => Buffer.from(s).toString('base64url');
const jwt = (sub) => `${b64('{"alg":"HS256"}')}.${b64(JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + 3600 }))}.sig`;
const at = (min) => new Date(Date.UTC(2026, 11, 9, 4, min)).toISOString();
const msg = (seq, sender, text, min = seq) => ({ id: `id${seq}`, seq, sender, kind: 'text', text, created_at: at(min) });
const wait = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

function fakeFetch(route) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const u = new URL(url);
    const path = u.pathname.replace('/apps/a/chat/me', '') + u.search;
    calls.push({ method: init.method ?? 'GET', path, body: init.body ? JSON.parse(init.body) : undefined });
    const [status, body] = route(init.method ?? 'GET', path, init.body ? JSON.parse(init.body) : undefined) ?? [404, { error: 'not found' }];
    return { ok: status < 400, status, json: async () => body };
  };
  fn.calls = calls;
  return fn;
}

// Every text a rendered tree shows, joined.
const mount = (el) => {
  let r;
  act(() => {
    r = TestRenderer.create(el);
  });
  return r;
};
const texts = (node) => node.findAll((n) => n.type === 'Text').map((n) => [].concat(n.props.children).join('')).join(' | ');

test('strings: every language has every key, and tags fall back sensibly', () => {
  const keys = Object.keys(CHAT_UI_STRINGS.en).sort();
  for (const [lang, s] of Object.entries(CHAT_UI_STRINGS)) assert.deepEqual(Object.keys(s).sort(), keys, lang);
  assert.equal(chatUIStrings('zh-Hant-HK').send, '傳送');
  assert.equal(chatUIStrings('zh').send, '发送');
  assert.equal(chatUIStrings('ja-JP').send, '送信');
  assert.equal(chatUIStrings('de').send, 'Send');
});

test('helpers: initials, titles, previews and times', () => {
  assert.equal(initials('Ann Lee'), 'AL');
  assert.equal(initials('bob'), 'BO');
  assert.equal(initials(''), '?');
  const names = { ann: 'Ann', bob: 'Bob', cy: 'Cy' };
  const dn = (id) => names[id];
  assert.equal(conversationTitle({ id: 'c', members: [{ user_id: 'ann' }, { user_id: 'bob' }, { user_id: 'cy' }] }, { me: 'ann', displayName: dn }), 'Bob, Cy');
  assert.equal(conversationTitle({ id: 'c', name: 'Trip', members: [] }), 'Trip');
  const s = CHAT_UI_STRINGS.en;
  assert.equal(previewText(msg(1, 'ann', 'hi\nthere'), { strings: s, me: 'ann' }), 'You: hi there');
  assert.equal(previewText({ ...msg(2, 'bob', ''), attachments: [{ id: 'f', name: 'a.png' }] }, { strings: s, me: 'ann', displayName: dn }), 'Bob: 📎 a.png');
  assert.equal(previewText({ ...msg(3, 'bob', ''), deleted_at: at(4) }, { strings: s }), s.deleted);
  assert.equal(previewText({ seq: 4, kind: 'system', text: 'Bob joined' }, { strings: s }), 'Bob joined');
  const now = new Date(2026, 11, 9, 15, 0);
  assert.equal(formatListTime(new Date(2026, 11, 9, 9, 5).toISOString(), s, now), '09:05');
  assert.equal(formatListTime(new Date(2026, 11, 8, 9, 5).toISOString(), s, now), 'Yesterday');
  assert.equal(formatListTime(new Date(2026, 10, 2).toISOString(), s, now), '11/2');
});

test('messageRows: newest first, day separators, runs by sender', () => {
  const ms = [msg(1, 'bob', 'a', 0), msg(2, 'bob', 'b', 1), msg(3, 'ann', 'c', 2), msg(4, 'bob', 'd', 30)];
  const rows = messageRows(ms, { strings: CHAT_UI_STRINGS.en });
  assert.deepEqual(rows.map((r) => r.key), ['m-4', 'm-3', 'm-2', 'm-1', 'day-1']);
  const bySeq = Object.fromEntries(rows.filter((r) => r.message).map((r) => [r.message.seq, r]));
  assert.deepEqual([bySeq[1].first, bySeq[1].last], [true, false]);
  assert.deepEqual([bySeq[2].first, bySeq[2].last], [false, true]);
  assert.deepEqual([bySeq[4].first, bySeq[4].last], [true, true]);
});

test('list store with previews asks for last_message and keeps it live', async () => {
  const fetch = fakeFetch((m, p) =>
    p.startsWith('/conversations?') ? [200, { conversations: [{ id: 'c', members: [], last_seq: 1, last_message: msg(1, 'bob', 'hi') }], next: '' }] : undefined,
  );
  const client = createChatClient({ appId: 'a', token: jwt('ann'), fetch });
  const store = createConversationListStore(client, { previews: true });
  await store.refresh();
  assert.match(fetch.calls[0].path, /include=last_message/);
  store.apply('chat.message', { conversation_id: 'c', message: msg(2, 'bob', 'again') });
  assert.equal(store.get().conversations[0].last_message.text, 'again');
  store.apply('chat.message_updated', { conversation_id: 'c', message: { ...msg(2, 'bob', ''), deleted_at: at(5) } });
  assert.ok(store.get().conversations[0].last_message.deleted_at);
  store.apply('chat.conversation', { conversation: { id: 'c', name: 'Renamed', members: [], last_seq: 2 } });
  assert.equal(store.get().conversations[0].last_message.seq, 2);
  const plain = createConversationListStore(client);
  await plain.refresh();
  assert.doesNotMatch(fetch.calls[1].path, /include/);
});

test('ConversationList shows titles, previews and unread counts', async () => {
  const fetch = fakeFetch((m, p) =>
    p.startsWith('/conversations?')
      ? [200, { conversations: [{ id: 'c', members: [{ user_id: 'ann' }, { user_id: 'bob' }], last_seq: 2, unread: 2, updated_at: at(2), last_message: msg(2, 'bob', 'See you soon') }], next: '' }]
      : undefined,
  );
  const client = createChatClient({ appId: 'a', token: jwt('ann'), fetch });
  const picked = [];
  let r;
  await act(async () => {
    r = TestRenderer.create(h(ChatUIProvider, { displayName: (id) => ({ bob: 'Bob Chen' })[id] ?? id }, h(ConversationList, { client, onSelect: (c) => picked.push(c.id) })));
  });
  await wait();
  const list = r.root.find((n) => n.type === 'FlatList');
  assert.equal(list.props.data.length, 1);
  const row = mount(list.props.renderItem({ item: list.props.data[0] }));
  const shown = texts(row.root);
  assert.match(shown, /Bob Chen/);
  assert.match(shown, /Bob Chen: See you soon/);
  assert.match(shown, /\| 2/);
  row.root.find((n) => n.type === 'Pressable').props.onPress();
  assert.deepEqual(picked, ['c']);
});

function conversationServer() {
  const messages = [msg(1, 'bob', 'Hi Ann'), msg(2, 'ann', 'Hello!')];
  let seq = 2;
  return fakeFetch((m, p, body) => {
    if (m === 'GET' && p === '/conversations/c') return [200, { conversation: { id: 'c', members: [{ user_id: 'ann', read_seq: 1 }, { user_id: 'bob', read_seq: 2 }], last_seq: seq } }];
    if (m === 'GET' && p.startsWith('/conversations/c/messages')) return [200, { messages, last_seq: seq }];
    if (m === 'POST' && p === '/conversations/c/messages') {
      const sent = { ...msg(++seq, 'ann', body.text ?? ''), attachments: body.attachments };
      messages.push(sent);
      return [201, { message: sent }];
    }
    if (m === 'PUT' && p.startsWith('/conversations/c/messages/')) {
      const s = Number(p.split('/').pop());
      const i = messages.findIndex((x) => x.seq === s);
      messages[i] = { ...messages[i], text: body.text, edited_at: at(50) };
      return [200, { message: messages[i] }];
    }
    if (m === 'POST' && p === '/conversations/c/read') return [200, { read_seq: body.seq }];
    if (m === 'POST' && p === '/conversations/c/typing') return [200, {}];
    if (m === 'POST' && p === '/conversations/c/attachments') return [201, { attachment: { id: 'f1', name: 'a.png', content_type: 'image/png' } }];
    if (m === 'POST' && p.endsWith('/reports')) return [201, { report: { id: 'r' } }];
    return undefined;
  });
}

test('ConversationView: messages, Seen, send, edit, report, attach', async () => {
  const fetch = conversationServer();
  const client = createChatClient({ appId: 'a', token: jwt('ann'), fetch });
  client.upload = async () => ({ id: 'f1', name: 'a.png', content_type: 'image/png' });
  let r;
  await act(async () => {
    r = TestRenderer.create(h(ConversationView, { client, conversationId: 'c', onPickAttachment: async () => ({ uri: 'file:///a.png', name: 'a.png', type: 'image/png' }) }));
  });
  await wait();
  const rows = () => r.root.find((n) => n.type === 'FlatList' && n.props.inverted);
  const render = (row) => mount(rows().props.renderItem({ item: row }));
  const mine = rows().props.data.find((x) => x.message?.seq === 2);
  assert.match(texts(render(mine).root), /Hello!.*Seen/);
  assert.ok(fetch.calls.some((c) => c.method === 'POST' && c.path === '/conversations/c/read'));

  // Type and send.
  const input = () => r.root.find((n) => n.type === 'TextInput');
  await act(async () => input().props.onChangeText('How are you?'));
  await act(async () => r.root.find((n) => n.props.testID === 'chat-send').props.onPress());
  await wait();
  assert.ok(fetch.calls.some((c) => c.method === 'POST' && c.path === '/conversations/c/typing'));
  assert.ok(fetch.calls.some((c) => c.method === 'POST' && c.path === '/conversations/c/messages' && c.body.text === 'How are you?'));
  assert.equal(input().props.value, '');

  // Long press my message: Edit puts it in the composer, saving edits it.
  const sent = rows().props.data.find((x) => x.message?.text === 'How are you?');
  const sentBubble = render(sent).root.find((n) => n.props.testID === `message-${sent.message.seq}`);
  await act(async () => sentBubble.props.onLongPress());
  const sheet = () => r.root.find((n) => n.type === 'Modal');
  assert.equal(sheet().props.visible, true);
  assert.match(texts(sheet()), /Edit.*Delete/);
  assert.doesNotMatch(texts(sheet()), /Report/);
  await act(async () => sheet().findAll((n) => n.type === 'Pressable' && texts(n) === 'Edit')[0].props.onPress());
  assert.equal(input().props.value, 'How are you?');
  await act(async () => input().props.onChangeText('How are you doing?'));
  await act(async () => r.root.find((n) => n.props.testID === 'chat-send').props.onPress());
  await wait();
  assert.ok(fetch.calls.some((c) => c.method === 'PUT' && c.body?.text === 'How are you doing?'));

  // Someone else's message can be reported, not edited.
  const theirs = rows().props.data.find((x) => x.message?.seq === 1);
  const theirBubble = render(theirs).root.find((n) => n.props.testID === 'message-1');
  await act(async () => theirBubble.props.onLongPress());
  assert.doesNotMatch(texts(sheet()), /Edit/);
  await act(async () => sheet().findAll((n) => n.type === 'Pressable' && texts(n) === 'Report')[0].props.onPress());
  await wait();
  assert.ok(fetch.calls.some((c) => c.method === 'POST' && c.path === '/conversations/c/messages/1/reports'));

  // Attach: uploads, then sends the attachment.
  await act(async () => r.root.find((n) => n.props.testID === 'chat-attach').props.onPress());
  await wait();
  assert.ok(fetch.calls.some((c) => c.method === 'POST' && c.path === '/conversations/c/messages' && c.body.attachments?.[0]?.id === 'f1'));
  await act(async () => r.unmount());
});

test('ConversationView speaks the provider language', async () => {
  const client = createChatClient({ appId: 'a', token: jwt('ann'), fetch: conversationServer() });
  let r;
  await act(async () => {
    r = TestRenderer.create(h(ChatUIProvider, { locale: 'zh-TW', theme: { accent: '#e5484d' } }, h(ConversationView, { client, conversationId: 'c' })));
  });
  await wait();
  assert.equal(r.root.find((n) => n.type === 'TextInput').props.placeholder, '輸入訊息');
  await act(async () => r.unmount());
});
