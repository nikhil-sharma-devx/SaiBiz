import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Text } from 'react-native-paper';
import { Card, Money, Row, SegmentRow, Skeleton } from './components';
import { colors, radius, spacing, type, typo } from './theme';
import { todayIso, useDbQuery } from './hooks';
import { presetRange } from './dateRange';
import { ownerOverview } from '@/repos/ownerQueries';
import { formatINR } from '@/domain/money';

const COST_ROWS: { key: 'materials' | 'labour' | 'electricity' | 'maintenance' | 'transport' | 'other'; label: string }[] = [
  { key: 'materials', label: 'Materials used' }, { key: 'labour', label: 'Labour' }, { key: 'electricity', label: 'Electricity' },
  { key: 'maintenance', label: 'Maintenance' }, { key: 'transport', label: 'Transport' }, { key: 'other', label: 'Other expenses' },
];

/** The owner's month at a glance: sales, costs, profit, cash movement, and what is owed each way. */
export function OwnerMonth() {
  const router = useRouter();
  const today = todayIso();
  const [which, setWhich] = useState<'month' | 'last'>('month');
  const { data: o } = useDbQuery((db) => { const r = presetRange(which, today); return ownerOverview(db, today, r.from, r.to); }, [which]);

  return (
    <Card style={{ gap: spacing.md, marginTop: spacing.lg }}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={[type.overline, { color: colors.muted }]}>Your business</Text>
        <View style={{ width: 190 }}><SegmentRow value={which} onChange={setWhich} options={[{ value: 'month', label: 'This month' }, { value: 'last', label: 'Last month' }]} /></View>
      </Row>
      {!o ? <><Skeleton h={64} /><Skeleton h={120} /></> : (
        <>
          <Row style={{ gap: spacing.md }}>
            <View style={{ flex: 1 }}><Text style={{ color: colors.muted, ...typo.caption }}>Sales (before GST)</Text><Money paise={o.salesPaise} bold size={18} /></View>
            <View style={{ flex: 1 }}><Text style={{ color: colors.muted, ...typo.caption }}>Costs (incurred)</Text><Money paise={o.totalCostPaise} bold size={18} /></View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.muted, ...typo.caption }}>{o.profitPaise >= 0 ? 'Profit' : 'Loss'}</Text>
              <Money paise={Math.abs(o.profitPaise)} bold size={18} color={o.profitPaise >= 0 ? colors.green : colors.red} />
              {o.profitPercent !== null ? <Text style={{ color: o.profitPaise >= 0 ? colors.green : colors.red, ...typo.caption }}>{o.profitPercent}%</Text> : null}
            </View>
          </Row>

          <View style={{ gap: 4 }}>
            {COST_ROWS.filter((c) => o.costs[c.key] > 0).map((c) => (
              <Row key={c.key} style={{ justifyContent: 'space-between' }}>
                <Text style={{ color: colors.muted }}>{c.label}</Text>
                <Text style={{ fontVariant: ['tabular-nums'] }}>{formatINR(o.costs[c.key], false)}</Text>
              </Row>
            ))}
            {o.totalCostPaise === 0 ? <Text style={{ color: colors.muted, ...typo.caption }}>No costs recorded yet. Log daily materials, crew work, bills and maintenance to see your profit.</Text> : null}
            {o.costs.materials === 0 && o.salesPaise > 0 ? <Text style={{ color: colors.orange, ...typo.caption }}>No materials logged, so profit looks higher than it is. Add the daily materials in Brick costing.</Text> : null}
          </View>

          <View style={{ height: 1, backgroundColor: colors.border }} />
          <Row style={{ justifyContent: 'space-between' }}>
            <View><Text style={{ color: colors.muted, ...typo.caption }}>Received</Text><Money paise={o.receivedPaise} bold /></View>
            <View><Text style={{ color: colors.muted, ...typo.caption }}>Paid out (cash)</Text><Money paise={o.paidOutPaise} bold /></View>
            <View style={{ alignItems: 'flex-end' }}><Text style={{ color: colors.muted, ...typo.caption }}>Net cash</Text><Money paise={Math.abs(o.netCashPaise)} bold color={o.netCashPaise >= 0 ? colors.green : colors.red} /></View>
          </Row>
          <Text style={{ color: colors.muted, ...typo.caption }}>Profit counts a cost when it is incurred (month to date for this month). Cash counts payments on the day they are made, so it is not the same as profit.</Text>

          <Row style={{ gap: spacing.sm }}>
            <Pressable onPress={() => router.push('/payments')} accessibilityRole="button" accessibilityLabel="Money to collect" style={({ pressed }) => ({ flex: 1, backgroundColor: colors.blueBg, borderRadius: radius.md, padding: spacing.md, opacity: pressed ? 0.85 : 1 })}>
              <Text style={{ color: colors.muted, ...typo.caption }}>Customers owe you</Text>
              <Money paise={o.toCollect.totalPaise} bold size={18} />
              <Text style={{ color: o.toCollect.overduePaise ? colors.red : colors.muted, ...typo.caption }}>{o.toCollect.overduePaise ? `${formatINR(o.toCollect.overduePaise, false)} overdue` : `${o.toCollect.customers} customer${o.toCollect.customers === 1 ? '' : 's'}`}</Text>
            </Pressable>
            <Pressable onPress={() => router.push('/money-to-pay')} accessibilityRole="button" accessibilityLabel="Money to pay" style={({ pressed }) => ({ flex: 1, backgroundColor: colors.blueBg, borderRadius: radius.md, padding: spacing.md, opacity: pressed ? 0.85 : 1 })}>
              <Text style={{ color: colors.muted, ...typo.caption }}>You owe</Text>
              <Money paise={o.toPay.totalPaise} bold size={18} />
              <Text style={{ color: o.toPay.overduePaise ? colors.red : colors.muted, ...typo.caption }}>{o.toPay.overduePaise ? `${formatINR(o.toPay.overduePaise, false)} overdue` : `${o.toPay.count} item${o.toPay.count === 1 ? '' : 's'}`}</Text>
            </Pressable>
          </Row>
        </>
      )}
    </Card>
  );
}
