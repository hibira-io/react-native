import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import TestRenderer from 'react-test-renderer';
import { AppState, Linking } from 'react-native';
import { HibiraPush } from '../push.js';
import { InAppMessageHost, InAppMessages, SESSION_GAP_MS, closeLabel, eligible, pick, safeLink } from '../in-app.js';
import { fakePushApi, memoryStorage } from './fake-push-api.mjs';

const { act, createElement: h } = React;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const tick = (ms = 25) => new Promise((r) => setTimeout(r, ms));
// Waits until fn() is truthy (the client loads and reports in the background).
async function until(fn, ms = 1000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${fn}`);
    await new Promise((r) => setTimeout(r, 2));
  }
}
const msg = (id, extra = {}) => ({ id, priority: 0, trigger: { type: 'session_start' }, content: { title: `T ${id}`, body: 'B', buttons: [] }, ...extra });

// Serves in-app messages and records reports; anything else goes to the device API.
function server(messages, api = fakePushApi()) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ method: init.method ?? 'GET', path: u.pathname, search: u.search, body: init.body ? JSON.parse(init.body) : undefined });
    if (u.pathname.endsWith('/in-app')) return new Response(JSON.stringify({ messages }), { status: 200 });
    if (u.pathname.includes('/reporting_api/')) return new Response('', { status: 202 });
    if (u.pathname.endsWith('/tags')) return new Response('', { status: 200 });
    return api.fetch(url, init);
  };
  return { fetch, calls, api, reports: () => calls.filter((c) => c.path.includes('/reporting_api/')).map((c) => c.body) };
}

test('eligible follows schedule and frequency', () => {
  const now = Date.parse('2026-12-09T10:00:00Z');
  assert.equal(eligible(msg('a'), {}, new Set(), now), true);
  assert.equal(eligible(msg('a'), { a: { n: 1, last: now } }, new Set(), now), false, 'once');
  assert.equal(eligible(msg('a', { start_at: '2026-12-10T00:00:00Z' }), {}, new Set(), now), false);
  assert.equal(eligible(msg('a', { end_at: '2026-12-09T09:00:00Z' }), {}, new Set(), now), false);
  const every = msg('a', { frequency: { type: 'every_session' } });
  assert.equal(eligible(every, { a: { n: 5, last: now } }, new Set(), now), true);
  assert.equal(eligible(every, {}, new Set(['a']), now), false);
  const limited = msg('a', { frequency: { type: 'limited', max: 2, gap_hours: 24 } });
  assert.equal(eligible(limited, { a: { n: 1, last: now - 25 * 36e5 } }, new Set(), now), true);
  assert.equal(eligible(limited, { a: { n: 1, last: now - 3600e3 } }, new Set(), now), false, 'gap');
  assert.equal(eligible(limited, { a: { n: 2, last: 0 } }, new Set(), now), false, 'max');
});

test('pick takes the highest priority that may show', () => {
  const list = [msg('a', { priority: 10 }), msg('b', { priority: 50 }), msg('c', { priority: 90 })];
  assert.equal(pick(list, () => true, { c: { n: 1, last: 0 } }, new Set()).id, 'b');
  assert.equal(pick(list, (m) => m.id === 'a', {}, new Set()).id, 'a');
  assert.equal(pick([], () => true, {}, new Set()), null);
});

test('closeLabel and safeLink', () => {
  assert.equal(closeLabel('zh-TW'), '關閉');
  assert.equal(closeLabel('zh-Hant-HK'), '關閉');
  assert.equal(closeLabel('zh-CN'), '关闭');
  assert.equal(closeLabel('ja-JP'), '閉じる');
  assert.equal(closeLabel('de'), 'Close');
  assert.equal(safeLink('myapp://cart'), true);
  assert.equal(safeLink('https://x.io'), true);
  for (const bad of ['javascript:alert(1)', 'DATA:text/html,x', 'file:///etc', 'vbscript:x', 'blob:x', 'about:blank', 'cart', 42]) {
    assert.equal(safeLink(bad), false, String(bad));
  }
});

test('without a device it asks the visitor endpoint with the locale, and shows on session start', async () => {
  const srv = server([msg('a'), msg('b', { priority: 5, trigger: { type: 'event', event: 'checkout' } })]);
  const inApp = new InAppMessages({ instanceId: 'inst-1', endpoint: 'https://push.test/', locale: 'zh-TW', fetch: srv.fetch });
  const seen = [];
  inApp.subscribe((m) => seen.push(m?.id ?? null));
  inApp.start();
  await until(() => inApp.current);
  const get = srv.calls.find((c) => c.path.endsWith('/in-app'));
  assert.equal(get.path, '/device_api/v1/instances/inst-1/in-app');
  assert.equal(get.search, '?locale=zh-TW');
  assert.equal(inApp.current?.id, 'a');
  assert.deepEqual(srv.reports(), [{ event: 'iam_impression', messageId: 'a' }]);
  inApp.dismiss();
  assert.equal(inApp.current, null);
  await inApp.trigger('checkout');
  await tick();
  assert.equal(inApp.current?.id, 'b');
  inApp.stop();
  assert.deepEqual(seen, ['a', null, 'b', null]);
  assert.equal(AppState.listeners, 0);
});

test('with a registered device it uses the device endpoint, reports sessions and sets tags', async () => {
  const srv = server([
    msg('a', { content: { title: 'Pro', buttons: [{ id: 'yes', label: 'Yes', action: 'tag', tag_key: 'wants_pro', tag_value: '1' }] } }),
  ]);
  const push = new HibiraPush({ instanceId: 'inst-1', endpoint: 'https://push.test', getToken: async () => ({ platform: 'fcm', token: 't' }), fetch: srv.fetch });
  await push.start();
  const inApp = new InAppMessages({ push, appVersion: '2.1.0', fetch: srv.fetch });
  inApp.start();
  await until(() => inApp.current && srv.reports().some((r) => r.event === 'session'));
  assert.ok(srv.calls.some((c) => c.path === '/device_api/v1/instances/inst-1/devices/fcm/fcm-1/in-app'));
  const session = srv.reports().find((r) => r.event === 'session');
  assert.equal(session.deviceId, 'fcm-1');
  assert.equal(session.appVersion, '2.1.0');
  inApp.press(inApp.current.content.buttons[0]);
  await tick();
  const tags = srv.calls.find((c) => c.path.endsWith('/tags'));
  assert.equal(tags.method, 'PUT');
  assert.deepEqual(tags.body, { tags: { wants_pro: '1' } });
  assert.deepEqual(srv.reports().find((r) => r.event === 'iam_click'), { event: 'iam_click', messageId: 'a', buttonId: 'yes', deviceId: 'fcm-1' });
  inApp.stop();
});

test('buttons open only safe links, and onAction can take over', async () => {
  Linking.opened.length = 0;
  const buttons = [
    { id: 'u', label: 'Go', action: 'url', url: 'https://hibira.io' },
    { id: 'bad', label: 'Bad', action: 'deeplink', url: 'javascript:alert(1)' },
    { id: 'd', label: 'App', action: 'deeplink', url: 'myapp://cart' },
  ];
  const list = buttons.map((b, i) => msg(`m${i}`, { frequency: { type: 'every_session' }, trigger: { type: 'event', event: b.id }, content: { buttons: [b] } }));
  const srv = server(list);
  const handled = [];
  const inApp = new InAppMessages({ instanceId: 'inst-1', fetch: srv.fetch, onAction: ({ button }) => (button.id === 'd' ? (handled.push('d'), true) : undefined) });
  for (const b of buttons) {
    await inApp.trigger(b.id);
    await tick();
    inApp.press(inApp.current.content.buttons[0]);
  }
  assert.deepEqual(Linking.opened, ['https://hibira.io']);
  assert.deepEqual(handled, ['d']);
});

test('frequency is remembered in storage and a long absence starts a new session', async () => {
  const storage = memoryStorage();
  const srv = server([msg('once'), msg('each', { priority: -1, frequency: { type: 'every_session' } })]);
  const first = new InAppMessages({ instanceId: 'inst-1', fetch: srv.fetch, storage });
  first.start();
  await until(() => first.current);
  assert.equal(first.current.id, 'once');
  first.dismiss();
  first.stop();

  const relaunch = new InAppMessages({ instanceId: 'inst-1', fetch: srv.fetch, storage });
  relaunch.start();
  await until(() => relaunch.current);
  assert.equal(relaunch.current.id, 'each', '"once" is not shown again');
  relaunch.dismiss();

  const realNow = Date.now;
  try {
    AppState.set('background');
    const back = Date.now();
    Date.now = () => back + SESSION_GAP_MS + 1;
    AppState.set('active');
    await until(() => relaunch.current);
    assert.equal(relaunch.current?.id, 'each', 'shown again in the new session');
  } finally {
    Date.now = realNow;
  }
  relaunch.stop();
  await relaunch.resetFrequency();
  assert.equal(storage.items.size, 0);
});

test('a message waiting behind another is shown after it closes', async () => {
  const srv = server([msg('a', { priority: 9 }), msg('b', { trigger: { type: 'event', event: 'x' } })]);
  const inApp = new InAppMessages({ instanceId: 'inst-1', fetch: srv.fetch });
  inApp.start();
  await until(() => inApp.current);
  await inApp.trigger('x');
  await tick();
  assert.equal(inApp.current.id, 'a');
  inApp.dismiss();
  assert.equal(inApp.current.id, 'b');
  inApp.stop();
});

test('InAppMessageHost renders modal and banner, and the close button dismisses', async () => {
  const srv = server([
    msg('m', { content: { layout: 'modal', title: 'Sale', body: '50% off', image_url: 'https://x.io/a.png', buttons: [{ id: 'ok', label: 'Shop', action: 'dismiss' }] } }),
    msg('b', { trigger: { type: 'event', event: 'b' }, content: { layout: 'banner_top', title: 'Hi', image_url: 'https://x.io/a.png' } }),
  ]);
  const inApp = new InAppMessages({ instanceId: 'inst-1', fetch: srv.fetch, locale: 'zh-TW' });
  let r;
  await act(async () => {
    r = TestRenderer.create(h(InAppMessageHost, { messages: inApp }));
  });
  assert.equal(r.toJSON(), null);
  await act(async () => {
    inApp.start();
    await until(() => inApp.current);
  });
  assert.equal(r.root.findAllByType('Modal').length, 1);
  assert.ok(r.root.findAllByType('Image').length >= 1);
  const texts = r.root.findAllByType('Text').map((t) => t.props.children);
  assert.ok(texts.includes('Sale') && texts.includes('50% off') && texts.includes('Shop'));
  const close = r.root.find((n) => n.props.testID === 'hibira-in-app-close');
  assert.equal(close.props.accessibilityLabel, '關閉');
  await act(async () => close.props.onPress());
  assert.equal(r.toJSON(), null);
  assert.deepEqual(srv.reports().map((x) => x.event), ['iam_impression', 'iam_dismiss']);

  await act(async () => {
    await inApp.trigger('b');
    await tick();
  });
  assert.equal(r.root.findAllByType('Modal').length, 0, 'a banner is not a modal');
  assert.equal(r.root.findAllByType('Image').length, 0, 'banners leave the image out');
  await act(async () => inApp.stop());
  r.unmount();
});
