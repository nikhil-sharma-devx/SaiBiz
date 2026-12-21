import React, { Children, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Switch, Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Card } from './components';
import { colors, spacing, type } from './theme';

export { Skeleton } from './components';

type Icon = keyof typeof MaterialCommunityIcons.glyphMap;

/** Soft-tint rounded-square icon: radius = size × 0.32, icon = size × 0.5, 12% tint. */
export function IconBadge({ icon, size = 36, tone = 'primary' }: { icon: Icon; size?: number; tone?: 'primary' | 'negative' | 'positive' | 'warning' | 'neutral' }) {
  const map = { primary: [colors.blueBg, colors.accent], negative: [colors.redBg, colors.red], positive: [colors.greenBg, colors.green], warning: [colors.orangeBg, colors.orange], neutral: [colors.surfaceAlt, colors.muted] } as const;
  const [bg, fg] = map[tone];
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.32, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }} accessible={false} importantForAccessibility="no-hide-descendants">
      <MaterialCommunityIcons name={icon} size={size * 0.5} color={fg} />
    </View>
  );
}

/** Overline section title with an optional text action. */
export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={s.sectionHead}>
      <Text accessibilityRole="header" style={[type.overline, { color: colors.muted }]}>{title}</Text>
      {action && onAction ? <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button" accessibilityLabel={`${title}: ${action}`}><Text style={[type.label, { color: colors.accent }]}>{action}</Text></Pressable> : null}
    </View>
  );
}

/** Inset card of rows; falsy children are dropped so no stray dividers. */
export function Group({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children).filter(Boolean);
  return (
    <Card style={{ padding: 0, paddingHorizontal: spacing.lg, overflow: 'hidden' }}>
      {rows.map((r, i) => <View key={i}>{i > 0 ? <View style={s.divider} /> : null}{r}</View>)}
    </Card>
  );
}

/** Row: badge + title + current-value subtitle + chevron. min-height 56. */
export function ListRow({ icon, title, subtitle, onPress, destructive, trailing, chevron = true }: {
  icon: Icon; title: string; subtitle?: string; onPress?: () => void; destructive?: boolean; trailing?: ReactNode; chevron?: boolean;
}) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      style={({ pressed }) => [s.row, pressed && { opacity: 0.6 }]}>
      <IconBadge icon={icon} tone={destructive ? 'negative' : 'primary'} />
      <View style={{ flex: 1 }}>
        <Text style={[type.bodyStrong, { color: destructive ? colors.red : colors.text }]} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={[type.caption, { color: colors.muted }]} numberOfLines={2}>{subtitle}</Text> : null}
      </View>
      {trailing}
      {onPress && chevron ? <MaterialCommunityIcons name="chevron-right" size={20} color={colors.subtle} /> : null}
    </Pressable>
  );
}

/** Whole row toggles, not just the switch. */
export function SwitchRow({ icon, title, subtitle, value, onValueChange }: { icon: Icon; title: string; subtitle?: string; value: boolean; onValueChange: (v: boolean) => void }) {
  return (
    <Pressable onPress={() => onValueChange(!value)} accessibilityRole="switch" accessibilityState={{ checked: value }} accessibilityLabel={title} style={({ pressed }) => [s.row, pressed && { opacity: 0.6 }]}>
      <IconBadge icon={icon} />
      <View style={{ flex: 1 }}>
        <Text style={[type.bodyStrong, { color: colors.text }]}>{title}</Text>
        {subtitle ? <Text style={[type.caption, { color: colors.muted }]}>{subtitle}</Text> : null}
      </View>
      <Switch value={value} onValueChange={onValueChange} color={colors.accent} accessibilityLabel={title} />
    </Pressable>
  );
}

/** Inline error card: message + retry; the rest of the screen keeps rendering. */
export function ErrorCard({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Card style={{ borderColor: colors.red, gap: spacing.sm }} onPress={onRetry}>
      <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
        <MaterialCommunityIcons name="alert-circle-outline" size={18} color={colors.red} />
        <Text style={[type.bodyStrong, { color: colors.red, flex: 1 }]}>{message}</Text>
      </View>
      {onRetry ? <Text style={[type.caption, { color: colors.muted }]}>Your data is safe on this phone. Tap to try again.</Text> : null}
    </Card>
  );
}

const s = StyleSheet.create({
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.sm, marginBottom: spacing.sm },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 48 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: 10 },
});
