import React from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, { FadeIn, FadeOut, ReduceMotion, ZoomIn } from 'react-native-reanimated';
import { create } from 'zustand';
import { colors, radius, raised, spacing, type } from './theme';

export type DialogTone = 'info' | 'warning' | 'danger' | 'success';
export interface DialogAction { key: string; label: string; kind?: 'primary' | 'danger' | 'quiet' }
export interface DialogOptions {
  title: string;
  message?: string;
  tone?: DialogTone;
  icon?: keyof typeof MaterialCommunityIcons.glyphMap;
  /** Shown top to bottom. The first is the main choice. Tapping outside or going back answers `null`. */
  actions: DialogAction[];
}
interface Pending extends DialogOptions { id: number; resolve: (key: string | null) => void }

const useDialogStore = create<{ item: Pending | null; open: (p: Pending) => void; close: () => void }>((set) => ({
  item: null, open: (p) => set({ item: p }), close: () => set({ item: null }),
}));

/** Ask the user something. Resolves with the chosen action's key, or `null` when dismissed. One at a time. */
export function showDialog(o: DialogOptions): Promise<string | null> {
  return new Promise((resolve) => {
    const cur = useDialogStore.getState().item;
    cur?.resolve(null);
    useDialogStore.getState().open({ ...o, id: Date.now() + Math.random(), resolve });
  });
}

const TONE: Record<DialogTone, { icon: keyof typeof MaterialCommunityIcons.glyphMap; fg: string; bg: string }> = {
  info: { icon: 'information-outline', fg: colors.accent, bg: colors.blueBg },
  success: { icon: 'check-circle-outline', fg: colors.green, bg: colors.blueBg },
  warning: { icon: 'alert-outline', fg: colors.orange, bg: colors.orangeBg },
  danger: { icon: 'trash-can-outline', fg: colors.red, bg: colors.redBg },
};

/** Mount once at the root. Replaces the plain system alert with a dialog that matches the app. */
export function DialogHost() {
  const item = useDialogStore((s) => s.item);
  const close = useDialogStore((s) => s.close);
  if (!item) return null;
  const tone = TONE[item.tone ?? 'info'];
  const answer = (key: string | null) => { close(); item.resolve(key); };
  return (
    <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={() => answer(null)}>
      <Animated.View entering={FadeIn.duration(140).reduceMotion(ReduceMotion.System)} exiting={FadeOut.duration(120)} style={s.scrim}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => answer(null)} accessibilityLabel="Close" accessibilityRole="button" />
        <Animated.View key={item.id} entering={ZoomIn.duration(170).reduceMotion(ReduceMotion.System)} style={[s.card, raised]} accessibilityViewIsModal>
          <View style={[s.badge, { backgroundColor: tone.bg }]}>
            <MaterialCommunityIcons name={item.icon ?? tone.icon} size={26} color={tone.fg} />
          </View>
          <Text style={s.title} accessibilityRole="header">{item.title}</Text>
          {item.message ? <Text style={s.msg}>{item.message}</Text> : null}
          <View style={s.actions}>
            {item.actions.map((a, i) => {
              const kind = a.kind ?? (i === 0 ? 'primary' : 'quiet');
              return (
                <Pressable key={a.key} accessibilityRole="button" onPress={() => answer(a.key)}
                  style={({ pressed }) => [s.btn, kind === 'primary' && { backgroundColor: colors.accent }, kind === 'danger' && { backgroundColor: colors.red }, kind === 'quiet' && s.quiet, pressed && { opacity: 0.75 }]}>
                  <Text style={[s.btnText, kind === 'quiet' && { color: colors.text }]}>{a.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const s = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: colors.overlay, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  card: { width: '100%', maxWidth: 420, backgroundColor: colors.card, borderRadius: radius.xl, padding: spacing.xl, alignItems: 'center', gap: spacing.sm },
  badge: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xs },
  title: { ...type.headline, color: colors.text, textAlign: 'center' },
  msg: { ...type.body, color: colors.muted, textAlign: 'center' },
  actions: { alignSelf: 'stretch', gap: spacing.sm, marginTop: spacing.md },
  btn: { minHeight: 48, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
  quiet: { backgroundColor: 'transparent' },
  btnText: { ...type.bodyStrong, color: '#FFFFFF' },
});
