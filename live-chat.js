/**
 * Hibira Live Chat inside a React Native or Expo app: the workspace's chat,
 * full screen, with the same AI assistant, team inbox, business hours and
 * look as on your website. Add the app's bundle ID / package name in Live
 * Chat › Mobile apps first; each app ID counts as one site of your plan.
 * Needs react-native-webview.
 *
 *   import { LiveChat } from '@hibira-io/react-native/live-chat';
 *   <LiveChat workspace="ws_..." appId="com.example.shop" onClose={() => setOpen(false)} />
 */
import { createElement as h, useCallback, useMemo } from 'react';
import { Linking } from 'react-native';
import { WebView } from 'react-native-webview';

export const DEFAULT_LIVE_CHAT_URL = 'https://api.hibira.io/live-chat';

const esc = encodeURIComponent;
const trim = (u) => {
  let end = u.length;
  while (end > 0 && u[end - 1] === '/') end--;
  return u.slice(0, end);
};

function deviceLanguage() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale || '';
  } catch {
    return '';
  }
}

/**
 * The page the web view loads: /w/app/<workspace>?app=<id>, with the
 * visitor's details after "#", which never reach a server log.
 */
export function liveChatURL(o) {
  const lang = o.language ?? deviceLanguage();
  let u = `${trim(o.baseUrl || DEFAULT_LIVE_CHAT_URL)}/w/app/${esc(o.workspace)}?app=${esc(String(o.appId || '').toLowerCase())}`;
  if (lang) u += `&lang=${esc(lang)}`;
  const f = [];
  if (o.user) {
    f.push(['user_id', o.user.id], ['user_hash', o.user.hash]);
  }
  const name = o.user?.name ?? o.name;
  const email = o.user?.email ?? o.email;
  if (name != null) f.push(['name', name]);
  if (email != null) f.push(['email', email]);
  if (o.screen != null) f.push(['screen', o.screen]);
  if (o.topic != null) f.push(['topic', o.topic]);
  if (o.color != null) f.push(['color', o.color]);
  if (f.length) u += '#' + f.map(([k, v]) => `${esc(k)}=${esc(String(v))}`).join('&');
  return u;
}

/** The event in a message from the page's bridge, null for anything else. */
export function parseLiveChatEvent(data) {
  let o;
  try {
    o = typeof data === 'string' ? JSON.parse(data) : data;
  } catch {
    return null;
  }
  if (!o || typeof o !== 'object') return null;
  const s = (k) => (typeof o[k] === 'string' ? o[k] : '');
  switch (o.type) {
    case 'ready':
    case 'close':
      return { type: o.type };
    case 'message':
      return { type: 'message', name: s('name'), text: s('text') };
    default:
      return null;
  }
}

/**
 * Whether a link stays in the web view (Live Chat's own page) or goes to
 * the system (links in messages, files, the privacy policy).
 */
export function staysInChat(url, baseUrl = DEFAULT_LIVE_CHAT_URL) {
  if (/^(about|blob|data):/.test(url)) return true;
  let link, base;
  try {
    link = new URL(url);
    base = new URL(trim(baseUrl));
  } catch {
    return false;
  }
  return link.protocol === base.protocol && link.host === base.host && link.pathname.startsWith(trim(base.pathname) + '/w/app/');
}

/**
 * The chat in a web view. Render it full screen (a modal or a screen of its
 * own); onClose is called when the visitor closes the chat, onEvent with
 * every event ({type:'ready'|'close'|'message', name?, text?}).
 */
export function LiveChat({ onEvent, onClose, style, ...options }) {
  const uri = useMemo(() => liveChatURL(options), [JSON.stringify(options)]);
  const base = options.baseUrl || DEFAULT_LIVE_CHAT_URL;
  const onMessage = useCallback(
    (e) => {
      const ev = parseLiveChatEvent(e?.nativeEvent?.data);
      if (!ev) return;
      onEvent?.(ev);
      if (ev.type === 'close') onClose?.();
    },
    [onEvent, onClose],
  );
  const onShouldStartLoadWithRequest = useCallback(
    (r) => {
      if (r.isTopFrame === false || staysInChat(r.url, base)) return true;
      Linking.openURL(r.url).catch(() => {});
      return false;
    },
    [base],
  );
  return h(WebView, {
    source: { uri },
    style: [{ flex: 1 }, style],
    onMessage,
    onShouldStartLoadWithRequest,
    originWhitelist: ['https://*', 'http://*', 'about:*', 'blob:*', 'data:*'],
    setSupportMultipleWindows: false,
    javaScriptEnabled: true,
    domStorageEnabled: true,
    allowsInlineMediaPlayback: true,
    keyboardDisplayRequiresUserAction: false,
    automaticallyAdjustContentInsets: false,
    contentInsetAdjustmentBehavior: 'never',
  });
}
