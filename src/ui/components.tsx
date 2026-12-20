import React, { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { ActivityIndicator, HelperText, Text, TextInput } from 'react-native-paper';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, { FadeInDown, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Controller, type Control, type FieldValues, type Path } from 'react-hook-form';
import { formatINR } from '@/domain/money';
import { EASE_OUT, colors, gradients, radius, shadow, spacing } from './theme';

const APressable = Animated.createAnimatedComponent(Pressable);
type Icon = keyof typeof MaterialCommunityIcons.glyphMap;

/** Pressable with a physical 3D press: scales down and tilts toward the finger. */
export function PressableScale({ children, onPress, onLongPress, style, disabled, scaleTo = 0.97, haptic, accessibilityLabel, accessibilityRole = 'button', hitSlop }: {
  children: ReactNode; onPress?: () => void; onLongPress?: () => void; style?: StyleProp<ViewStyle>; disabled?: boolean; scaleTo?: number; haptic?: boolean;
  accessibilityLabel?: string; accessibilityRole?: 'button' | 'link' | 'radio'; hitSlop?: number;
}) {
  const p = useSharedValue(0);
  const reduced = useReducedMotion();
  const anim = useAnimatedStyle(() => ({
    transform: [{ perspective: 900 }, { scale: 1 - (1 - scaleTo) * p.get() }, { rotateX: `${reduced ? 0 : 3 * p.get()}deg` }],
  }));
  return (
    <APressable
      onPress={() => { if (haptic) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress?.(); }}
      onLongPress={onLongPress}
      onPressIn={() => p.set(withTiming(1, { duration: 110, easing: EASE_OUT }))}
      onPressOut={() => p.set(withTiming(0, { duration: 180, easing: EASE_OUT }))}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      style={[style, anim]}>
      {children}
    </APressable>
  );
}

/** Fade + rise on mount; stagger with `index`. Not for virtualized list rows. */
export function Reveal({ children, index = 0, style }: { children: ReactNode; index?: number; style?: StyleProp<ViewStyle> }) {
  return <Animated.View entering={FadeInDown.delay(Math.min(index, 8) * 55).duration(280).easing(EASE_OUT).reduceMotion(ReduceMotion.System)} style={style}>{children}</Animated.View>;
}

export function Screen({ children, scroll = true, footer, padded = true, tab = false }: { children: ReactNode; scroll?: boolean; footer?: ReactNode; padded?: boolean; tab?: boolean }) {
  const body = scroll ? (
    <ScrollView contentContainerStyle={[padded && { padding: spacing.lg }, { paddingBottom: tab ? 120 : 40 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>{children}</ScrollView>
  ) : (
    <View style={[{ flex: 1 }, padded && { padding: spacing.lg }]}>{children}</View>
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['bottom', 'left', 'right']}>
      <LinearGradient colors={gradients.glow} style={s.glow} pointerEvents="none" />
      {body}
      {footer ? <View style={s.footer}>{footer}</View> : null}
    </SafeAreaView>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  return onPress
    ? <PressableScale onPress={onPress} style={[s.card, style]}>{children}</PressableScale>
    : <View style={[s.card, style]}>{children}</View>;
}

/** The one primary call-to-action: gradient, glow, press depth, haptic. */
export function PrimaryButton({ label, icon, onPress, loading, disabled, style }: { label: string; icon?: Icon; onPress: () => void; loading?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle> }) {
  const off = disabled || loading;
  return (
    <PressableScale onPress={onPress} disabled={off} haptic style={[s.primaryWrap, off && { opacity: 0.6 }, style]}>
      <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.primary}>
        {loading ? <ActivityIndicator color="#fff" size={20} /> : icon ? <MaterialCommunityIcons name={icon} size={22} color="#fff" /> : null}
        <Text style={s.primaryLabel}>{label}</Text>
      </LinearGradient>
    </PressableScale>
  );
}

/** Floating gradient action button. `tab` lifts it above the floating tab bar. */
export function Fab({ label, onPress, icon = 'plus', tab }: { label: string; onPress: () => void; icon?: Icon; tab?: boolean }) {
  return (
    <View style={{ position: 'absolute', right: 16, bottom: tab ? 98 : 20 }} pointerEvents="box-none">
      <PrimaryButton label={label} icon={icon} onPress={onPress} style={{ paddingHorizontal: 0 }} />
    </View>
  );
}

/** Square icon tile for quick actions. */
export function ActionTile({ icon, label, onPress, primary }: { icon: Icon; label: string; onPress: () => void; primary?: boolean }) {
  return (
    <PressableScale onPress={onPress} haptic style={[s.tile, primary && { backgroundColor: 'transparent', borderWidth: 0 }]}>
      {primary ? <LinearGradient colors={gradients.primary} style={[StyleSheet.absoluteFill, { borderRadius: radius.lg }]} /> : null}
      <View style={[s.tileIcon, primary && { backgroundColor: '#ffffff30' }]}>
        <MaterialCommunityIcons name={icon} size={24} color={primary ? '#fff' : colors.accentDark} />
      </View>
      <Text style={{ fontSize: 12, fontWeight: '700', color: primary ? '#fff' : colors.text }} numberOfLines={1}>{label}</Text>
    </PressableScale>
  );
}

export const Money = ({ paise, bold, color, size }: { paise: number; bold?: boolean; color?: string; size?: number }) => (
  <Text style={{ fontVariant: ['tabular-nums'], fontWeight: bold ? '700' : '400', color: color ?? colors.text, fontSize: size }}>{formatINR(paise)}</Text>
);

export const Row = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => <View style={[s.row, style]}>{children}</View>;

export function Chip({ label, tone = 'gray' }: { label: string; tone?: 'green' | 'orange' | 'red' | 'blue' | 'gray' }) {
  const map = { green: [colors.greenBg, colors.green], orange: [colors.orangeBg, colors.orange], red: [colors.redBg, colors.red], blue: [colors.blueBg, colors.navy], gray: [colors.grayBg, colors.muted] } as const;
  const [bg, fg] = map[tone];
  return <View style={[s.chip, { backgroundColor: bg }]}><Text style={{ color: fg, fontSize: 12, fontWeight: '700' }}>{label}</Text></View>;
}

export const statusTone = (st: string): 'green' | 'orange' | 'red' | 'blue' | 'gray' =>
  st === 'paid' || st === 'synced' ? 'green' : st === 'partial' || st === 'pending' || st === 'syncing' ? 'orange' : st === 'overdue' || st === 'failed' || st === 'conflict' || st === 'cancelled' ? 'red' : st === 'unpaid' ? 'blue' : 'gray';

export const StatusChip = ({ status }: { status: string }) => <Chip label={status.replace(/^./, (c) => c.toUpperCase())} tone={statusTone(status)} />;

export function EmptyState({ title, hint, action, onAction }: { title: string; hint?: string; action?: string; onAction?: () => void }) {
  return (
    <View style={{ alignItems: 'center', padding: spacing.xl, gap: 10 }}>
      <LinearGradient colors={gradients.cyan} style={s.emptyIcon}><MaterialCommunityIcons name="star-four-points" size={28} color="#fff" /></LinearGradient>
      <Text variant="titleMedium" style={{ textAlign: 'center', fontWeight: '700' }}>{title}</Text>
      {hint ? <Text style={{ color: colors.muted, textAlign: 'center' }}>{hint}</Text> : null}
      {action && onAction ? <PrimaryButton label={action} icon="plus" onPress={onAction} style={{ marginTop: 6, alignSelf: 'stretch' }} /> : null}
    </View>
  );
}

export const Loading = () => <View style={{ padding: 32 }}><ActivityIndicator /></View>;

export function SectionCard({ title, children, collapsible = false, initiallyOpen = true, right }: { title: string; children: ReactNode; collapsible?: boolean; initiallyOpen?: boolean; right?: ReactNode }) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <Card style={{ marginBottom: spacing.md }}>
      <Pressable onPress={collapsible ? () => setOpen(!open) : undefined} style={s.sectionHead} accessibilityRole={collapsible ? 'button' : undefined}>
        <Text variant="titleSmall" style={{ color: colors.navy, flex: 1 }}>{title}</Text>
        {right}
        {collapsible ? <MaterialCommunityIcons name={open ? 'chevron-up' : 'chevron-down'} size={22} color={colors.muted} /> : null}
      </Pressable>
      {open ? <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>{children}</View> : null}
    </Card>
  );
}

interface FormTextProps<T extends FieldValues> {
  control: Control<T>;
  name: Path<T>;
  label: string;
  keyboardType?: 'default' | 'numeric' | 'decimal-pad' | 'phone-pad' | 'email-address' | 'number-pad';
  multiline?: boolean;
  autoCapitalize?: 'none' | 'characters' | 'words' | 'sentences';
  right?: ReactNode;
  disabled?: boolean;
  placeholder?: string;
  onChangeExtra?: (v: string) => void;
  maxLength?: number;
}

export function FormText<T extends FieldValues>({ control, name, label, keyboardType, multiline, autoCapitalize, disabled, placeholder, onChangeExtra, maxLength, right }: FormTextProps<T>) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <View>
          <TextInput
            mode="outlined"
            label={label}
            value={field.value == null ? '' : String(field.value)}
            onChangeText={(v) => { field.onChange(v); onChangeExtra?.(v); }}
            onBlur={field.onBlur}
            keyboardType={keyboardType}
            multiline={multiline}
            autoCapitalize={autoCapitalize}
            disabled={disabled}
            placeholder={placeholder}
            maxLength={maxLength}
            error={!!fieldState.error}
            right={right as never}
            style={{ backgroundColor: colors.card }}
            outlineStyle={{ borderRadius: radius.sm }}
            dense
          />
          {fieldState.error ? <HelperText type="error" visible>{fieldState.error.message}</HelperText> : null}
        </View>
      )}
    />
  );
}

export function SegmentRow<V extends string>({ value, onChange, options, horizontal }: { value: V; onChange: (v: V) => void; options: { value: V; label: string }[]; horizontal?: boolean }) {
  const pills = options.map((o) => {
    const on = o.value === value;
    return (
      <PressableScale key={o.value} onPress={() => onChange(o.value)} accessibilityRole="radio" scaleTo={0.95} style={[s.seg, on && s.segOn]}>
        <Text style={{ color: on ? '#fff' : colors.text, fontWeight: '700', fontSize: 13 }}>{o.label}</Text>
      </PressableScale>
    );
  });
  return horizontal
    ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4, paddingHorizontal: 2 }}>{pills}</ScrollView>
    : <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>{pills}</View>;
}

export const KeyValue = ({ k, v, bold }: { k: string; v: ReactNode; bold?: boolean }) => (
  <Row style={{ justifyContent: 'space-between', paddingVertical: 3 }}>
    <Text style={{ color: colors.muted }}>{k}</Text>
    {typeof v === 'string' ? <Text style={{ fontWeight: bold ? '700' : '400', flexShrink: 1, textAlign: 'right' }}>{v}</Text> : v}
  </Row>
);

const s = StyleSheet.create({
  glow: { position: 'absolute', top: 0, left: 0, right: 0, height: 240 },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, ...shadow },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, alignSelf: 'flex-start' },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 28 },
  footer: { padding: spacing.md, backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border },
  seg: { paddingHorizontal: 16, minHeight: 40, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  segOn: { backgroundColor: colors.accentDark, borderColor: colors.accentDark, shadowColor: colors.accentDark, shadowOpacity: 0.35, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
  primaryWrap: { borderRadius: radius.md, shadowColor: colors.accentDark, shadowOpacity: 0.4, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  primary: { height: 54, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  primaryLabel: { color: '#fff', fontSize: 16, fontWeight: '800', letterSpacing: 0.2 },
  tile: { flex: 1, minHeight: 88, borderRadius: radius.lg, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 8, ...shadow },
  tileIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.blueBg, alignItems: 'center', justifyContent: 'center' },
  emptyIcon: { width: 64, height: 64, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
