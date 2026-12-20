import React, { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { ActivityIndicator, Button, HelperText, Text, TextInput } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Controller, type Control, type FieldValues, type Path } from 'react-hook-form';
import { formatINR } from '@/domain/money';
import { colors, spacing } from './theme';

export function Screen({ children, scroll = true, footer, padded = true }: { children: ReactNode; scroll?: boolean; footer?: ReactNode; padded?: boolean }) {
  const body = scroll ? (
    <ScrollView contentContainerStyle={[padded && { padding: spacing.lg }, { paddingBottom: 40 }]} keyboardShouldPersistTaps="handled">{children}</ScrollView>
  ) : (
    <View style={[{ flex: 1 }, padded && { padding: spacing.lg }]}>{children}</View>
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['bottom', 'left', 'right']}>
      {body}
      {footer ? <View style={s.footer}>{footer}</View> : null}
    </SafeAreaView>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const inner = <View style={[s.card, style]}>{children}</View>;
  return onPress ? <Pressable onPress={onPress} android_ripple={{ color: '#0001' }} accessibilityRole="button">{inner}</Pressable> : inner;
}

export const Money = ({ paise, bold, color, size }: { paise: number; bold?: boolean; color?: string; size?: number }) => (
  <Text style={{ fontVariant: ['tabular-nums'], fontWeight: bold ? '700' : '400', color: color ?? colors.text, fontSize: size }}>{formatINR(paise)}</Text>
);

export const Row = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => <View style={[s.row, style]}>{children}</View>;

export function Chip({ label, tone = 'gray' }: { label: string; tone?: 'green' | 'orange' | 'red' | 'blue' | 'gray' }) {
  const map = { green: [colors.greenBg, colors.green], orange: [colors.orangeBg, colors.orange], red: [colors.redBg, colors.red], blue: [colors.blueBg, colors.navy], gray: [colors.grayBg, colors.muted] } as const;
  const [bg, fg] = map[tone];
  return <View style={[s.chip, { backgroundColor: bg }]}><Text style={{ color: fg, fontSize: 12, fontWeight: '600' }}>{label}</Text></View>;
}

export const statusTone = (st: string): 'green' | 'orange' | 'red' | 'blue' | 'gray' =>
  st === 'paid' || st === 'synced' ? 'green' : st === 'partial' || st === 'pending' || st === 'syncing' ? 'orange' : st === 'overdue' || st === 'failed' || st === 'conflict' || st === 'cancelled' ? 'red' : st === 'unpaid' ? 'blue' : 'gray';

export const StatusChip = ({ status }: { status: string }) => <Chip label={status.replace(/^./, (c) => c.toUpperCase())} tone={statusTone(status)} />;

export function EmptyState({ title, hint, action, onAction }: { title: string; hint?: string; action?: string; onAction?: () => void }) {
  return (
    <View style={{ alignItems: 'center', padding: spacing.xl, gap: 8 }}>
      <Text variant="titleMedium" style={{ textAlign: 'center' }}>{title}</Text>
      {hint ? <Text style={{ color: colors.muted, textAlign: 'center' }}>{hint}</Text> : null}
      {action && onAction ? <Button mode="contained" onPress={onAction} style={{ marginTop: 8 }}>{action}</Button> : null}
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
        {collapsible ? <Text style={{ color: colors.muted, fontSize: 18 }}>{open ? '–' : '+'}</Text> : null}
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
            dense
          />
          {fieldState.error ? <HelperText type="error" visible>{fieldState.error.message}</HelperText> : null}
        </View>
      )}
    />
  );
}

export function SegmentRow<V extends string>({ value, onChange, options }: { value: V; onChange: (v: V) => void; options: { value: V; label: string }[] }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="radio" accessibilityState={{ selected: on }}
            style={[s.seg, on && { backgroundColor: colors.navy, borderColor: colors.navy }]}>
            <Text style={{ color: on ? '#fff' : colors.text, fontWeight: '600' }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export const KeyValue = ({ k, v, bold }: { k: string; v: ReactNode; bold?: boolean }) => (
  <Row style={{ justifyContent: 'space-between', paddingVertical: 3 }}>
    <Text style={{ color: colors.muted }}>{k}</Text>
    {typeof v === 'string' ? <Text style={{ fontWeight: bold ? '700' : '400', flexShrink: 1, textAlign: 'right' }}>{v}</Text> : v}
  </Row>
);

const s = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  chip: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, alignSelf: 'flex-start' },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 28 },
  footer: { padding: spacing.md, backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border },
  seg: { paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
});
