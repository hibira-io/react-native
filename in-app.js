/**
 * In-app messages for React Native and Expo: the pop-ups and banners made
 * in the Hibira portal (Push → In-app messages) or the API, shown inside
 * the app with React Native's own components.
 *
 *   import { InAppMessages, InAppMessageHost } from '@hibira-io/react-native/in-app';
 *
 *   const inApp = new InAppMessages({ push, storage: AsyncStorage });
 *   <InAppMessageHost messages={inApp} />   // once, near the app's root
 *   inApp.trigger('checkout');
 */
import { createElement as h, useEffect, useState } from 'react';
import { AppState, Image, Linking, Modal, Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';

export const DEFAULT_ENDPOINT = 'https://api.hibira.io';
/** A new session starts after this long in the background. */
export const SESSION_GAP_MS = 30 * 60 * 1000;

const CLOSE = { en: 'Close', 'zh-TW': '關閉', 'zh-CN': '关闭', ja: '閉じる', ko: '닫기', th: 'ปิด', vi: 'Đóng' };
export function closeLabel(locale = '') {
  const l = String(locale);
  if (/^zh-(TW|HK|Hant)/i.test(l)) return CLOSE['zh-TW'];
  if (/^zh/i.test(l)) return CLOSE['zh-CN'];
  return CLOSE[l.split('-')[0]] ?? CLOSE.en;
}

const UNSAFE = /^(javascript|data|vbscript|file|blob|about):/i;
export function safeLink(url) {
  return typeof url === 'string' && /^[a-z][a-z0-9+.-]*:/i.test(url) && !UNSAFE.test(url);
}

/** Whether message m may show now, from its schedule, frequency and what this device has shown. */
export function eligible(m, shown = {}, session = new Set(), now = Date.now()) {
  if (m.start_at && Date.parse(m.start_at) > now) return false;
  if (m.end_at && Date.parse(m.end_at) <= now) return false;
  const c = shown[m.id] ?? { n: 0, last: 0 };
  const f = m.frequency ?? { type: 'once' };
  switch (f.type) {
    case 'every_session':
      return !session.has(m.id);
    case 'limited':
      return !session.has(m.id) && c.n < Math.max(1, f.max ?? 1) && now - c.last >= (f.gap_hours ?? 0) * 36e5;
    default:
      return c.n === 0;
  }
}

/** The message for a trigger: the highest priority that may show. */
export function pick(messages, match, shown, session, now = Date.now()) {
  let best = null;
  for (const m of messages) {
    if (!match(m) || !eligible(m, shown, session, now)) continue;
    if (!best || (m.priority ?? 0) > (best.priority ?? 0)) best = m;
  }
  return best;
}

export class InAppMessages {
  /**
   * @param {object} config
   * @param {import('./push.js').HibiraPush} [config.push] a HibiraPush client:
   *   messages use the device's segments and language, tag buttons set tags,
   *   and sessions are reported for segments
   * @param {string} [config.instanceId] needed without push
   * @param {string} [config.endpoint]
   * @param {object} [config.storage] AsyncStorage-like store for how often
   *   each message was shown; without it, frequency resets on each launch
   * @param {string} [config.locale] for devices not registered yet
   * @param {string} [config.appVersion] reported with sessions
   * @param {(event: {message, button}) => boolean | void} [config.onAction]
   *   return true to handle a button yourself
   */
  constructor({ push, instanceId, endpoint, storage = null, locale, appVersion, onAction, fetch: f } = {}) {
    this.instanceId = instanceId ?? push?.instanceId;
    if (!this.instanceId) throw new Error('InAppMessages: pass push or instanceId');
    this._push = push ?? null;
    this._endpoint = trimSlashes(String(endpoint ?? push?._endpoint ?? DEFAULT_ENDPOINT));
    this._storage = storage;
    this._locale = locale ?? defaultLocale();
    this._appVersion = appVersion;
    this.onAction = onAction;
    this._fetch = f;
    this._messages = [];
    this._loaded = null;
    this._session = new Set();
    this._shown = null;
    this._current = null;
    this._queue = [];
    this._listeners = new Set();
    this._timers = new Set();
    this._backgroundAt = 0;
    this._appState = null;
  }

  get _key() {
    return `hibira-push:iam:${this.instanceId}`;
  }

  get messages() {
    return this._messages.slice();
  }

  /** The message on screen, or null. */
  get current() {
    return this._current;
  }

  /** Calls fn(message | null) when the message on screen changes. Returns an unsubscribe function. */
  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  /**
   * Starts a session now and at each return to the app after 30 minutes or
   * more away: reports it (with push), loads the messages and shows those
   * set to "When the app opens". Returns a stop function.
   */
  start() {
    if (!this._appState) {
      this._appState = AppState.addEventListener('change', (state) => {
        if (state === 'active') {
          if (this._backgroundAt && Date.now() - this._backgroundAt >= SESSION_GAP_MS) this._newSession();
          this._backgroundAt = 0;
        } else if (!this._backgroundAt) {
          this._backgroundAt = Date.now();
        }
      });
    }
    this._newSession();
    return () => this.stop();
  }

  /** Shows the messages set to trigger(event). */
  async trigger(event) {
    if (!this._loaded) this._loaded = this._load();
    await this._loaded;
    this._fire((m) => m.trigger?.type === 'event' && m.trigger.event === event);
  }

  /** Removes the message on screen, cancels pending ones and stops following the app's state. */
  stop() {
    for (const t of this._timers) clearTimeout(t);
    this._timers.clear();
    this._queue = [];
    this._appState?.remove();
    this._appState = null;
    this._setCurrent(null);
  }

  /** Forgets which messages this device has seen. */
  async resetFrequency() {
    this._shown = {};
    this._session.clear();
    await this._storage?.removeItem(this._key);
  }

  /** Called by the host when a button is pressed. */
  press(button) {
    const m = this._current;
    if (!m) return;
    const isDismiss = button.action === 'dismiss';
    this._report(isDismiss ? 'iam_dismiss' : 'iam_click', m.id, button.id);
    this._close();
    if (isDismiss) return;
    if (this.onAction?.({ message: m, button }) === true) return;
    if (button.action === 'url' && /^https:\/\//i.test(button.url ?? '')) Linking.openURL(button.url).catch(() => {});
    else if (button.action === 'deeplink' && safeLink(button.url)) Linking.openURL(button.url).catch(() => {});
    else if (button.action === 'tag' && button.tag_key && this._push) {
      this._push.setTags({ [button.tag_key]: button.tag_value ?? '' }).catch(() => {});
    }
  }

  /** Called by the host when the message is closed without a button. */
  dismiss() {
    const m = this._current;
    if (!m) return;
    this._report('iam_dismiss', m.id);
    this._close();
  }

  async _newSession() {
    this._session.clear();
    this._push?.reportSession({ locale: this._locale, appVersion: this._appVersion });
    this._loaded = this._load();
    await this._loaded;
    this._fire((m) => (m.trigger?.type ?? 'session_start') === 'session_start');
  }

  async _load() {
    if (this._shown == null) {
      try {
        this._shown = JSON.parse((await this._storage?.getItem(this._key)) ?? '{}') ?? {};
      } catch {
        this._shown = {};
      }
    }
    const inst = encodeURIComponent(this.instanceId);
    let deviceId = null;
    let platform = null;
    try {
      deviceId = (await this._push?.getDeviceId()) ?? null;
      platform = this._push?._state?.platform ?? null;
    } catch {
      deviceId = null;
    }
    this._deviceId = deviceId;
    const path =
      deviceId && platform
        ? `/device_api/v1/instances/${inst}/devices/${platform}/${encodeURIComponent(deviceId)}/in-app`
        : `/device_api/v1/instances/${inst}/in-app?locale=${encodeURIComponent(this._locale)}`;
    try {
      const res = await (this._fetch ?? globalThis.fetch)(this._endpoint + path);
      const body = res.ok ? await res.json() : null;
      this._messages = Array.isArray(body?.messages) ? body.messages : [];
    } catch {
      this._messages = [];
    }
  }

  _fire(match) {
    const m = pick(this._messages, match, this._shown ?? {}, this._session);
    if (!m) return;
    const delay = Math.max(0, Math.min(60, m.trigger?.delay_seconds ?? 0)) * 1000;
    const t = setTimeout(() => {
      this._timers.delete(t);
      this._enqueue(m);
    }, delay);
    this._timers.add(t);
  }

  _enqueue(m) {
    if (this._current) {
      if (this._current.id !== m.id && !this._queue.some((q) => q.id === m.id)) this._queue.push(m);
      return;
    }
    this._show(m);
  }

  _show(m) {
    if (!eligible(m, this._shown ?? {}, this._session)) return this._next();
    const c = this._shown[m.id] ?? { n: 0, last: 0 };
    this._shown[m.id] = { n: c.n + 1, last: Date.now() };
    this._session.add(m.id);
    this._storage?.setItem(this._key, JSON.stringify(this._shown))?.catch?.(() => {});
    this._setCurrent(m);
    this._report('iam_impression', m.id);
  }

  _close() {
    this._setCurrent(null);
    this._next();
  }

  _next() {
    const n = this._queue.shift();
    if (n) this._show(n);
  }

  _setCurrent(m) {
    this._current = m;
    for (const fn of [...this._listeners]) fn(m);
  }

  _report(event, messageId, buttonId) {
    const body = { event, messageId };
    if (buttonId) body.buttonId = buttonId;
    if (this._deviceId) body.deviceId = this._deviceId;
    try {
      Promise.resolve(
        (this._fetch ?? globalThis.fetch)(`${this._endpoint}/reporting_api/v2/instances/${encodeURIComponent(this.instanceId)}/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      ).catch(() => {});
    } catch {
      // Reports are best effort.
    }
  }
}

/** The current in-app message of `messages`, or null; re-renders when it changes. */
export function useInAppMessage(messages) {
  const [m, setM] = useState(messages?.current ?? null);
  useEffect(() => {
    if (!messages) return undefined;
    setM(messages.current);
    return messages.subscribe(setM);
  }, [messages]);
  return m;
}

const LIGHT = { background: '#ffffff', text: '#1f2328', muted: '#57606a', border: 'rgba(31,35,40,0.14)', accent: '#2563eb', onAccent: '#ffffff' };
const DARK = { background: '#1f2329', text: '#e6edf3', muted: '#9da7b3', border: 'rgba(230,237,243,0.16)', accent: '#2563eb', onAccent: '#ffffff' };

/**
 * Shows the current message of `messages`: a dimmed modal, full screen, or a
 * banner at the top or bottom. Render it once near the app's root.
 * `theme` overrides colors; `dark` forces a scheme (default: the system's).
 */
export function InAppMessageHost({ messages, theme, dark, locale }) {
  const m = useInAppMessage(messages);
  const scheme = useColorScheme?.() ?? 'light';
  if (!m) return null;
  const t = { ...((dark ?? scheme === 'dark') ? DARK : LIGHT), ...theme };
  const c = m.content ?? {};
  const layout = ['modal', 'banner_top', 'banner_bottom', 'fullscreen'].includes(c.layout) ? c.layout : 'modal';
  const banner = layout === 'banner_top' || layout === 'banner_bottom';
  const full = layout === 'fullscreen';
  const label = closeLabel(locale ?? messages._locale);
  const buttons = (c.buttons ?? []).slice(0, 2);

  const card = h(
    View,
    {
      style: [s.card, { backgroundColor: t.background }, banner && s.banner, full && s.full],
      accessibilityViewIsModal: !banner,
      accessible: false,
      testID: 'hibira-in-app',
    },
    c.image_url && /^https:\/\//i.test(c.image_url) && !banner
      ? h(Image, { source: { uri: c.image_url }, style: [s.image, full && s.imageFull], accessibilityIgnoresInvertColors: true, accessible: false })
      : null,
    c.title ? h(Text, { style: [s.title, { color: t.text }, full && s.center], accessibilityRole: 'header' }, c.title) : null,
    c.body ? h(Text, { style: [s.body, { color: t.muted }, full && s.center] }, c.body) : null,
    buttons.length
      ? h(
          View,
          { style: [s.row, full && s.rowCenter] },
          buttons.map((b, i) =>
            h(
              Pressable,
              {
                key: b.id || String(i),
                accessibilityRole: 'button',
                accessibilityLabel: b.label,
                onPress: () => messages.press(b),
                style: [s.button, !banner && s.grow, i === 0 ? { backgroundColor: t.accent, borderColor: t.accent } : { borderColor: t.border }],
              },
              h(Text, { style: [s.buttonText, { color: i === 0 ? t.onAccent : t.text }] }, b.label),
            ),
          ),
        )
      : null,
    h(
      Pressable,
      {
        accessibilityRole: 'button',
        accessibilityLabel: label,
        hitSlop: 8,
        onPress: () => messages.dismiss(),
        style: [s.close, full && s.closeFull],
        testID: 'hibira-in-app-close',
      },
      h(Text, { style: [s.closeText, { color: t.muted }] }, '✕'),
    ),
  );

  if (banner) {
    return h(
      View,
      { pointerEvents: 'box-none', style: [s.bannerWrap, layout === 'banner_top' ? s.top : s.bottom] },
      card,
    );
  }
  return h(
    Modal,
    { visible: true, transparent: !full, animationType: 'fade', onRequestClose: () => messages.dismiss(), statusBarTranslucent: true },
    h(
      View,
      { style: full ? [s.fullWrap, { backgroundColor: t.background }] : s.dim },
      full ? null : h(Pressable, { style: s.backdrop, onPress: () => messages.dismiss(), accessible: false }),
      card,
    ),
  );
}

function trimSlashes(s) {
  let end = s.length;
  while (end > 0 && s[end - 1] === '/') end--;
  return s.slice(0, end);
}

function defaultLocale() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale || 'en';
  } catch {
    return 'en';
  }
}

const s = StyleSheet.create({
  dim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  fullWrap: { flex: 1, justifyContent: 'center' },
  card: {
    width: '100%', maxWidth: 420, borderRadius: 16, padding: 20, paddingRight: 20,
    shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 8,
  },
  banner: { maxWidth: 640, borderRadius: 12, paddingVertical: 14, paddingLeft: 16, paddingRight: 52 },
  full: { maxWidth: 560, alignSelf: 'center', shadowOpacity: 0, elevation: 0, paddingTop: 56 },
  bannerWrap: { position: 'absolute', left: 8, right: 8, alignItems: 'center' },
  top: { top: 52 },
  bottom: { bottom: 24 },
  image: { width: '100%', height: 160, borderRadius: 10, marginBottom: 12 },
  imageFull: { height: 260 },
  title: { fontSize: 18, fontWeight: '700', paddingRight: 28 },
  body: { fontSize: 15, lineHeight: 21, marginTop: 6 },
  center: { textAlign: 'center', paddingRight: 0 },
  row: { flexDirection: 'row', gap: 8, marginTop: 14 },
  rowCenter: { justifyContent: 'center' },
  button: { minHeight: 44, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1 },
  buttonText: { fontSize: 15, fontWeight: '600' },
  close: { position: 'absolute', top: 4, right: 4, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  closeFull: { top: 48 },
  closeText: { fontSize: 18 },
});
