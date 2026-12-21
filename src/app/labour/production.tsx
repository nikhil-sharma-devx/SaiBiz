import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Stack } from 'expo-router';
import { Button, Text } from 'react-native-paper';
import { Card, Chip, EmptyState, Loading, Row, Screen, SegmentRow } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { ProductionDialog } from '@/ui/labourDialogs';
import { colors, spacing } from '@/ui/theme';
import { confirm, dmy, todayIso, useAction, useDbQuery } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { voidProduction } from '@/services/labourService';
import { getOpsSettings } from '@/services/opsSettings';
import { listGroups, listProduction, type ProductionRow } from '@/repos/labourQueries';
import { PRESET_LABELS, resolveRange, type RangePreset } from '@/export/dateRanges';
import { formatINR, milliToDecimal } from '@/domain/money';

const PRESETS: RangePreset[] = ['today', 'this_week', 'this_month', 'custom'];

export default function ProductionLog() {
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const [preset, setPreset] = useState<RangePreset>('this_week');
  const [custom, setCustom] = useState({ from: todayIso(), to: todayIso() });
  const [groupId, setGroupId] = useState('');
  const [dlg, setDlg] = useState<{ initial: ProductionRow | null } | null>(null);
  const range = useMemo(() => { try { return resolveRange(preset, todayIso(), preset === 'custom' ? custom : undefined); } catch { return null; } }, [preset, custom]);
  const { data } = useDbQuery(async (db) => ({
    rows: range ? await listProduction(db, { ...range, groupId: groupId || undefined }) : [], groups: await listGroups(db, true), settings: await getOpsSettings(db),
  }), [JSON.stringify(range), groupId]);

  if (!data) return <Screen><Loading /></Screen>;
  const { rows, groups, settings } = data;
  const qty = rows.reduce((a, r) => a + r.quantityMilli, 0);
  const cost = rows.reduce((a, r) => a + r.costPaise, 0);
  const days: { date: string; rows: ProductionRow[] }[] = [];
  for (const r of rows) { const l = days[days.length - 1]; if (l && l.date === r.date) l.rows.push(r); else days.push({ date: r.date, rows: [r] }); }

  return (
    <Screen footer={<Button mode="contained" icon="plus" onPress={() => setDlg({ initial: null })} disabled={groups.length === 0}>Add production</Button>}>
      <Stack.Screen options={{ title: 'Production log' }} />
      <SegmentRow horizontal value={preset} onChange={setPreset} options={PRESETS.map((p) => ({ value: p, label: PRESET_LABELS[p] }))} />
      {preset === 'custom' ? <Row><View style={{ flex: 1 }}><DateField label="From" value={custom.from} onChange={(v) => setCustom({ ...custom, from: v })} /></View><View style={{ flex: 1 }}><DateField label="To" value={custom.to} onChange={(v) => setCustom({ ...custom, to: v })} /></View></Row> : null}
      {groups.length > 1 ? <SegmentRow horizontal value={groupId} onChange={setGroupId} options={[{ value: '', label: 'All groups' }, ...groups.map((g) => ({ value: g.id, label: g.name }))]} /> : null}
      {!range ? <Text style={{ color: colors.red }}>&ldquo;From&rdquo; must be on or before &ldquo;To&rdquo;.</Text> : null}

      <Row style={{ marginVertical: spacing.sm }}>
        {([['Production', milliToDecimal(qty) || '0'], ['Labour cost', formatINR(cost)], ['Working days', String(days.length)]] as const).map(([k, v]) => (
          <Card key={k} style={{ flex: 1, padding: spacing.sm }}><Text style={{ color: colors.muted, fontSize: 11 }}>{k}</Text><Text style={{ fontWeight: '800' }}>{v}</Text></Card>
        ))}
      </Row>
      {days.length > 0 ? <Text style={{ color: colors.muted, fontSize: 12, marginBottom: spacing.sm }}>Average per working day: {milliToDecimal(Math.round(qty / days.length)) || '0'}</Text> : null}

      {days.length === 0 ? <Card><EmptyState title="No production in this period" hint={groups.length ? 'Tap “Add production” to record what was made.' : 'Add a labour group first.'} /></Card> : days.map((d) => (
        <Card key={d.date} style={{ marginBottom: spacing.sm, gap: 4 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '800', color: colors.navy }}>{dmy(d.date)}</Text>
            <Text style={{ fontWeight: '700' }}>{milliToDecimal(d.rows.reduce((a, r) => a + r.quantityMilli, 0))} · {formatINR(d.rows.reduce((a, r) => a + r.costPaise, 0))}</Text>
          </Row>
          {d.rows.map((r) => (
            <View key={r.id} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 4, gap: 2 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ flex: 1, fontWeight: '600' }}>{r.groupName}{r.productName ? ` · ${r.productName}` : ''}</Text>
                <Text style={{ fontWeight: '700' }}>{milliToDecimal(r.quantityMilli)} {r.unit}</Text>
              </Row>
              <Row style={{ flexWrap: 'wrap' }}>
                {r.startTime ? <Chip label={`${r.startTime}${r.endTime ? `–${r.endTime}` : ''}`} tone="blue" /> : null}
                {r.shift ? <Chip label={r.shift} tone="gray" /> : null}
                <Chip label={`${r.labourers} labourers`} tone="gray" />
                <Chip label={`₹${(r.ratePaise / 100).toFixed(2)} → ${formatINR(r.costPaise)}`} tone="green" />
              </Row>
              {r.notes ? <Text style={{ color: colors.muted, fontSize: 12 }}>{r.notes}</Text> : null}
              <Row>
                <Button compact onPress={() => setDlg({ initial: r })}>Edit</Button>
                <Button compact textColor={colors.red} onPress={async () => { if (await confirm('Remove this production entry?', 'Labour cost and any stock added for it are taken back.', 'Remove', true)) await run(() => voidProduction(env, r.id)); }}>Remove</Button>
              </Row>
            </View>
          ))}
        </Card>
      ))}
      <ProductionDialog visible={!!dlg} onDismiss={() => setDlg(null)} groups={groups} settings={settings} groupId={groupId || undefined} initial={dlg?.initial} />
    </Screen>
  );
}
