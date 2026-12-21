import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Portal, Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, { FadeInUp, FadeOut, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';
import { colors, layout, radius, raised } from './theme';

type Tone = 'success' | 'error' | 'info';
interface ToastItem { id: number; message: string; tone: Tone; action?: { label: string; onPress: () => void } }

const useToastStore = create<{ item: ToastItem | null; show: (t: Omit<ToastItem, 'id'>) => void; hide: () => void }>((set) => ({
  item: null,
  show: (t) => set({ item: { ...t, id: Date.now() + Math.random() } }),
  hide: () => set({ item: null }),
}));

/** Show a toast from anywhere. One at a time; a new one replaces the old. 3.5 s, or 8 s with an action (e.g. Undo). */
export function toast(message: string, opts: { tone?: Tone; action?: { label: string; onPress: () => void } } = {}) {
  useToastStore.getState().show({ message, tone: opts.tone ?? 'success', action: opts.action });
}

/** Error with a short title: `toastError('Could not save', e.message)`. Stays long enough to read. */
export function toastError(title: string, detail?: string) {
  toast(detail ? `${title}. ${detail}` : title, { tone: 'error' });
}

/** Errors stay up long enough to read (about 70 ms per character, 5–10 s). */
const durationFor = (i: ToastItem) => (i.action ? 8000 : i.tone === 'error' ? Math.min(10000, Math.max(5000, i.message.length * 70)) : 3500);

const ICON: Record<Tone, { name: keyof typeof MaterialCommunityIcons.glyphMap; color: string }> = {
  success: { name: 'check-circle-outline', color: colors.cyan },
  info: { name: 'information-outline', color: colors.cyan },
  error: { name: 'alert-circle-outline', color: colors.toastError },
};

/** Mount once at the root, inside the providers. */
export function ToastHost() {
  const item = useToastStore((s) => s.item);
  const hide = useToastStore((s) => s.hide);
  const insets = useSafeAreaInsets();
  useEffect(() => {
    if (!item) return;
    const h = setTimeout(hide, durationFor(item));
    return () => clearTimeout(h);
  }, [item, hide]);
  if (!item) return null;
  const ic = ICON[item.tone];
  return (
    <Portal>
    <View style={[s.host, { top: insets.top + 60 }]} pointerEvents="box-none">
      <Animated.View key={item.id} entering={FadeInUp.duration(180).reduceMotion(ReduceMotion.System)} exiting={FadeOut.duration(180)} style={[s.bar, raised]} accessibilityRole="alert" accessibilityLiveRegion="polite">
        <MaterialCommunityIcons name={ic.name} size={20} color={ic.color} />
        <Text style={s.msg}>{item.message}</Text>
        {item.action ? (
          <Pressable hitSlop={10} accessibilityRole="button" accessibilityLabel={item.action.label} onPress={() => { item.action?.onPress(); hide(); }}>
            <Text style={s.action}>{item.action.label}</Text>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
    </Portal>
  );
}

const s = StyleSheet.create({
  host: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.navyDark, borderRadius: radius.md, paddingVertical: 12, paddingHorizontal: 16, maxWidth: layout.sheetMaxWidth - 40, width: '100%' },
  msg: { flex: 1, color: colors.heroText, fontSize: 14, lineHeight: 19 },
  action: { color: colors.cyan, fontWeight: '600', fontSize: 14 },
});
