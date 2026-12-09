// Just enough of react-native for the hooks: an AppState tests drive by hand,
// and a Platform whose OS tests can set.
export const Platform = { OS: 'ios' };
const listeners = new Set();
export const AppState = {
  currentState: 'active',
  addEventListener(type, fn) {
    listeners.add(fn);
    return { remove: () => listeners.delete(fn) };
  },
  set(state) {
    AppState.currentState = state;
    for (const fn of [...listeners]) fn(state);
  },
  get listeners() {
    return listeners.size;
  },
};

// Host components for the chat UI kit: react-test-renderer renders them by name.
const host = (name) => name;
export const View = host('View');
export const Text = host('Text');
export const TextInput = host('TextInput');
export const Pressable = host('Pressable');
export const Image = host('Image');
export const FlatList = host('FlatList');
export const Modal = host('Modal');
export const ActivityIndicator = host('ActivityIndicator');
export const Linking = { opened: [], openURL(url) { Linking.opened.push(url); return Promise.resolve(); } };
export const StyleSheet = { create: (s) => s, hairlineWidth: 1 };
export const useColorScheme = () => 'light';
