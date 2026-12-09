import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import TestRenderer from 'react-test-renderer';
import { Linking } from 'react-native';
import { LiveChat, liveChatURL, parseLiveChatEvent, staysInChat } from '../live-chat.js';

const { act, createElement: h } = React;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

test('liveChatURL carries the visitor after #', () => {
  assert.equal(
    liveChatURL({
      workspace: 'ws_sakura',
      appId: 'Com.SakuraTea.Shop',
      user: { id: 'u 42', hash: 'abc', name: 'Kei Tanaka', email: 'kei@example.com' },
      screen: 'orders/42',
      topic: 'sales',
      language: 'ja',
      color: '#e5484d',
    }),
    'https://api.hibira.io/live-chat/w/app/ws_sakura?app=com.sakuratea.shop&lang=ja#user_id=u%2042&user_hash=abc&name=Kei%20Tanaka&email=kei%40example.com&screen=orders%2F42&topic=sales&color=%23e5484d',
  );
  assert.equal(
    liveChatURL({ workspace: 'ws_sakura', appId: 'com.sakuratea.shop', name: 'Kei', language: 'en-US', baseUrl: 'https://chat.example.com/' }),
    'https://chat.example.com/w/app/ws_sakura?app=com.sakuratea.shop&lang=en-US#name=Kei',
  );
});

test('parseLiveChatEvent', () => {
  assert.deepEqual(parseLiveChatEvent('{"type":"ready"}'), { type: 'ready' });
  assert.deepEqual(parseLiveChatEvent('{"type":"message","name":"Aya","text":"Hi"}'), { type: 'message', name: 'Aya', text: 'Hi' });
  assert.equal(parseLiveChatEvent('{"type":"other"}'), null);
  assert.equal(parseLiveChatEvent('nope'), null);
});

test('staysInChat', () => {
  assert.equal(staysInChat('https://api.hibira.io/live-chat/w/app/ws_sakura?app=x'), true);
  assert.equal(staysInChat('https://api.hibira.io/live-chat/w/f/a/b.pdf'), false);
  assert.equal(staysInChat('https://sakuratea.example/'), false);
});

test('LiveChat reports events and sends links to the system', () => {
  const events = [];
  let closed = 0;
  let r;
  act(() => {
    r = TestRenderer.create(h(LiveChat, { workspace: 'ws_sakura', appId: 'com.sakuratea.shop', language: 'en', onEvent: (e) => events.push(e), onClose: () => closed++ }));
  });
  const web = r.root.findByType('WebView');
  assert.equal(web.props.source.uri, 'https://api.hibira.io/live-chat/w/app/ws_sakura?app=com.sakuratea.shop&lang=en');
  act(() => web.props.onMessage({ nativeEvent: { data: '{"type":"message","name":"Aya","text":"Hi"}' } }));
  act(() => web.props.onMessage({ nativeEvent: { data: '{"type":"close"}' } }));
  assert.deepEqual(events.map((e) => e.type), ['message', 'close']);
  assert.equal(closed, 1);
  assert.equal(web.props.onShouldStartLoadWithRequest({ url: web.props.source.uri, isTopFrame: true }), true);
  assert.equal(web.props.onShouldStartLoadWithRequest({ url: 'https://sakuratea.example/shipping', isTopFrame: true }), false);
  assert.deepEqual(Linking.opened.slice(-1), ['https://sakuratea.example/shipping']);
});
