import React, { useEffect, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { ActivityIndicator, Button as PaperButton, HelperText, Text, TextInput } from 'react-native-paper';
import * as Haptics from 'expo-haptics';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, { FadeInDown, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Controller, type Control, type FieldValues, type Path } from 'react-hook-form';
import { formatINR } from '@/domain/money';
import { useSession } from '@/state/session';
import { EASE_OUT, colors, layout, radius, raised, shadow, spacing } from './theme';

const APressable = Animated.createAnimatedComponent(Pressable);
type Icon = keyof typeof MaterialCommunityIcons.glyphMap;

/** Pressable with a subtle scale-down press (no tilt). */
export function PressableScale({ children, onPress, onLongPress, style, disabled, scaleTo = 0.97, haptic, accessibilityLabel, accessibilityRole = 'button', hitSlop }: {
  children: ReactNode; onPress?: () => void; onLongPress?: () => void; style?: StyleProp<ViewStyle>; disabled?: boolean; scaleTo?: number; haptic?: boolean;
  accessibilityLabel?: string; accessibilityRole?: 'button' | 'link' | 'radio'; hitSlop?: number;
}) {
  const p = useSharedValue(0);
  const reduced = useReducedMotion();
  const anim = useAnimatedStyle(() => ({
    transform: [{ scale: reduced ? 1 : 1 - (1 - scaleTo) * p.get() }],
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

/** Pull-to-refresh for FlatList screens: syncs, then the live queries reload. */
export function useRefreshControl() {
  const syncNow = useSession((x) => x.syncNow);
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => { setRefreshing(true); try { await syncNow(); } finally { setRefreshing(false); } };
  return <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.accent} colors={[colors.accent]} progressBackgroundColor={colors.card} />;
}

/** Screen shell: safe area, gutter, pull-to-refresh (re-query + sync), centred content column on wide screens. */
export function Screen({ children, scroll = true, footer, padded = true, tab = false, onRefresh }: { children: ReactNode; scroll?: boolean; footer?: ReactNode; padded?: boolean; tab?: boolean; onRefresh?: () => Promise<void> | void }) {
  const { width } = useWindowDimensions();
  const wide = width >= layout.wideBreakpoint;
  const [refreshing, setRefreshing] = useState(false);
  const syncNow = useSession((x) => x.syncNow);
  const refresh = async () => {
    setRefreshing(true);
    try { await (onRefresh ? onRefresh() : syncNow()); } finally { setRefreshing(false); }
  };
  const column: ViewStyle = { width: '100%', maxWidth: layout.maxContentWidth, alignSelf: 'center' };
  const gutter = wide ? spacing.xxl : spacing.lg;
  const body = scroll ? (
    <ScrollView
      contentContainerStyle={[padded && { padding: gutter }, column, { paddingBottom: tab ? 120 : 40 }]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.accent} colors={[colors.accent]} progressBackgroundColor={colors.card} />}>
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1 }, column, padded && { padding: gutter }]}>{children}</View>
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['bottom', 'left', 'right']}>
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

/** The one primary call-to-action: solid accent, press feedback, haptic. */
export function PrimaryButton({ label, icon, onPress, loading, disabled, style, floating }: { label: string; icon?: Icon; onPress: () => void; loading?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; floating?: boolean }) {
  const off = disabled || loading;
  return (
    <PressableScale onPress={onPress} disabled={off} haptic style={[s.primaryWrap, floating && [s.floating, raised], off && { opacity: 0.6 }, style]}>
      <View style={s.primary}>
        {loading ? <ActivityIndicator color="#fff" size={20} /> : icon ? <MaterialCommunityIcons name={icon} size={22} color="#fff" /> : null}
        <Text style={s.primaryLabel}>{label}</Text>
      </View>
    </PressableScale>
  );
}

/** Floating action button. `tab` lifts it above the floating tab bar. */
export function Fab({ label, onPress, icon = 'plus', tab }: { label: string; onPress: () => void; icon?: Icon; tab?: boolean }) {
  return (
    <View style={{ position: 'absolute', right: spacing.lg, bottom: tab ? 98 : spacing.xl }} pointerEvents="box-none">
      <PrimaryButton floating label={label} icon={icon} onPress={onPress} />
    </View>
  );
}

/** Square icon tile for quick actions. */
export function ActionTile({ icon, label, onPress, primary }: { icon: Icon; label: string; onPress: () => void; primary?: boolean }) {
  return (
    <PressableScale onPress={onPress} haptic style={[s.tile, primary && { backgroundColor: colors.accent, borderColor: colors.accent }]}>
      <View style={[s.tileIcon, primary && { backgroundColor: 'rgba(255,255,255,0.2)' }]}>
        <MaterialCommunityIcons name={icon} size={24} color={primary ? '#fff' : colors.accentDark} />
      </View>
      <Text style={{ fontSize: 12, fontWeight: '600', color: primary ? '#fff' : colors.text }} numberOfLines={1}>{label}</Text>
    </PressableScale>
  );
}

export const Money = ({ paise, bold, color, size }: { paise: number; bold?: boolean; color?: string; size?: number }) => (
  <Text style={{ fontVariant: ['tabular-nums'], fontWeight: bold ? '700' : '400', color: color ?? colors.text, fontSize: size }}>{formatINR(paise)}</Text>
);

export const Row = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => <View style={[s.row, style]}>{children}</View>;

export function Chip({ label, tone = 'gray' }: { label: string; tone?: 'green' | 'orange' | 'red' | 'blue' | 'gray' }) {
  const map = { green: [colors.greenBg, colors.green], orange: [colors.orangeBg, colors.orange], red: [colors.redBg, colors.red], blue: [colors.blueBg, colors.accent], gray: [colors.grayBg, colors.muted] } as const;
  const [bg, fg] = map[tone];
  return <View style={[s.chip, { backgroundColor: bg }]}><Text style={{ color: fg, fontSize: 12, fontWeight: '600' }}>{label}</Text></View>;
}

export const statusTone = (st: string): 'green' | 'orange' | 'red' | 'blue' | 'gray' =>
  st === 'paid' || st === 'synced' ? 'green' : st === 'partial' || st === 'pending' || st === 'syncing' ? 'orange' : st === 'overdue' || st === 'failed' || st === 'conflict' || st === 'cancelled' ? 'red' : st === 'unpaid' ? 'blue' : 'gray';

export const StatusChip = ({ status }: { status: string }) => <Chip label={status.replace(/^./, (c) => c.toUpperCase())} tone={statusTone(status)} />;

export function EmptyState({ title, hint, action, onAction }: { title: string; hint?: string; action?: string; onAction?: () => void }) {
  return (
    <View style={{ alignItems: 'center', padding: spacing.xl, gap: 10 }}>
      <View style={s.emptyIcon}><MaterialCommunityIcons name="inbox-outline" size={28} color={colors.accent} /></View>
      <Text variant="titleMedium" style={{ textAlign: 'center', fontWeight: '600' }}>{title}</Text>
      {hint ? <Text style={{ color: colors.muted, textAlign: 'center' }}>{hint}</Text> : null}
      {action && onAction ? <PrimaryButton label={action} icon="plus" onPress={onAction} style={{ marginTop: 6, alignSelf: 'stretch' }} /> : null}
    </View>
  );
}

/** Opacity pulse .5↔1, 700 ms; shaped like the final content. Static when reduce-motion is on. */
export function Skeleton({ h = 16, w = '100%', r = radius.sm, style }: { h?: number; w?: number | `${number}%`; r?: number; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const o = useSharedValue(1);
  useEffect(() => { if (!reduced) o.set(withRepeat(withTiming(0.5, { duration: 700 }), -1, true)); }, [o, reduced]);
  const a = useAnimatedStyle(() => ({ opacity: o.get() }));
  return <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[{ height: h, width: w, borderRadius: r, backgroundColor: colors.border }, a, style]} />;
}

/** First-load placeholder shaped like list rows (no bare spinner). */
export const Loading = () => (
  <View style={{ gap: spacing.md }} accessibilityRole="progressbar" accessibilityLabel="Loading">
    {[0, 1, 2, 3].map((i) => <Skeleton key={i} h={i === 0 ? 20 : 56} w={i === 0 ? '45%' : '100%'} r={i === 0 ? radius.sm : radius.lg} />)}
  </View>
);

/** Shared text button: 12 radius, 44 min height (compact 36 + hitSlop = 48 effective target), 600 label. */
export function Button({ compact, style, contentStyle, labelStyle, ...rest }: React.ComponentProps<typeof PaperButton>) {
  return (
    <PaperButton
      compact={compact}
      hitSlop={compact ? { top: 6, bottom: 6, left: 4, right: 4 } : undefined}
      style={[{ borderRadius: radius.md }, style]}
      contentStyle={[{ minHeight: compact ? 36 : 44 }, contentStyle]}
      labelStyle={[{ fontWeight: '600' }, labelStyle]}
      {...rest}
    />
  );
}

export function SectionCard({ title, children, collapsible = false, initiallyOpen = true, right }: { title: string; children: ReactNode; collapsible?: boolean; initiallyOpen?: boolean; right?: ReactNode }) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <Card style={{ marginBottom: spacing.md }}>
      <Pressable onPress={collapsible ? () => setOpen(!open) : undefined} style={s.sectionHead} accessibilityRole={collapsible ? 'button' : undefined}>
        <Text variant="titleSmall" style={{ color: colors.text, fontWeight: '600', flex: 1 }}>{title}</Text>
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
        <Text style={{ color: on ? '#fff' : colors.text, fontWeight: '600', fontSize: 14 }}>{o.label}</Text>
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
  card: { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, ...shadow },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, alignSelf: 'flex-start' },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 28 },
  footer: { padding: spacing.md, backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border },
  seg: { paddingHorizontal: 16, minHeight: 40, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  segOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  primaryWrap: { borderRadius: radius.md },
  floating: { backgroundColor: colors.accent, borderRadius: radius.md },
  primary: { height: 52, minWidth: 52, paddingHorizontal: spacing.xl, borderRadius: radius.md, backgroundColor: colors.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  primaryLabel: { color: '#fff', fontSize: 16, fontWeight: '600' },
  tile: { flex: 1, minHeight: 88, borderRadius: radius.lg, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 8, ...shadow },
  tileIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.blueBg, alignItems: 'center', justifyContent: 'center' },
  emptyIcon: { width: 56, height: 56, borderRadius: 18, backgroundColor: colors.blueBg, alignItems: 'center', justifyContent: 'center' },
});
