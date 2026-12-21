import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Stack, useRouter, type Href } from 'expo-router';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Card, Chip, EmptyState, Loading, Money, Row, Screen, SectionCard, SegmentRow, Button } from '@/ui/components';
import { BarChart } from '@/ui/charts';
import { LabourPaymentDialog, ProductionDialog } from '@/ui/labourDialogs';
import { colors, spacing, typo } from '@/ui/theme';
import { dmy, todayIso, useDbQuery } from '@/ui/hooks';
import { getOpsSettings } from '@/services/opsSettings';
import { groupSummaries, labourDashboard, trend, listGroups, type Period } from '@/repos/labourQueries';
import { stockLevels } from '@/repos/queries';
import { ACTIVITY_LABEL, addDaysIso } from '@/domain/labourLedger';
import { formatINR, milliToDecimal } from '@/domain/money';

const RANGE: Record<Period, { days: number; label: string }> = { day: { days: 13, label: 'Daily' }, week: { days: 83, label: 'Weekly' }, month: { days: 364, label: 'Monthly' } };
const fmtQty = (v: number) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(v % 1_000_000 ? 1 : 0)}k` : `${Math.round(v / 1000)}`);
const fmtRs = (v: number) => (v >= 10_000_000 ? `₹${Math.round(v / 10_000) / 10}k` : `₹${Math.round(v / 100)}`);

export default function LabourHub() {
  const router = useRouter();
  const today = todayIso();
  const [period, setPeriod] = useState<Period>('day');
  const [dlg, setDlg] = useState<{ kind: 'production' | 'payment'; groupId?: string; balance?: number } | null>(null);
  const { data } = useDbQuery(async (db) => {
    const from = addDaysIso(today, -RANGE[period].days);
    return {
      dash: await labourDashboard(db, today), // An inactive crew you still owe stays visible.
      groups: (await groupSummaries(db, today, true)).filter((g) => g.isActive || g.balancePaise !== 0), allGroups: await listGroups(db, true), settings: await getOpsSettings(db),
      points: await trend(db, from, today, period), stock: await stockLevels(db),
    };
  }, [period]);

  const labels = useMemo(() => data?.points.map((p) => p.label) ?? [], [data]);
  if (!data) return <Screen><Loading /></Screen>;
  const { dash, groups, allGroups, settings, points, stock } = data;

  const go = (href: Href) => router.push(href);
  const logWork = () => (groups.length ? setDlg({ kind: 'production' }) : go('/labour/group-form'));
  const tools: { icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; hint: string; onPress: () => void }[] = [
    { icon: 'clipboard-check-outline', label: 'Attendance', hint: 'Who came today', onPress: () => go('/labour/attendance') },
    { icon: 'account-multiple-outline', label: 'Members', hint: 'People in each crew', onPress: () => go('/labour/members') },
    { icon: 'wall', label: 'Work log', hint: 'Every entry', onPress: () => go('/labour/production') },
    { icon: 'calculator-variant-outline', label: 'Daily materials', hint: 'Log fly ash, cement used', onPress: () => go('/costing/day') },
    { icon: 'cash-register', label: 'Brick costing', hint: 'Cost and profit per brick', onPress: () => go('/costing') },
    { icon: 'truck-delivery-outline', label: 'Transport', hint: 'Vehicles and trips', onPress: () => go('/transport') },
    { icon: 'warehouse', label: 'Inventory', hint: 'Stock in hand', onPress: () => go('/inventory') },
    { icon: 'chart-box-outline', label: 'Reports', hint: 'Totals and exports', onPress: () => go('/labour/reports') },
    { icon: 'cog-outline', label: 'Settings', hint: 'Links and defaults', onPress: () => go('/labour/settings') },
  ];

  const kpis: [string, React.ReactNode][] = [
    ['To pay crews', <Money key="o" paise={dash.outstandingPaise} bold size={18} color={dash.outstandingPaise ? colors.orange : colors.text} />],
    ["Today's labour cost", <Money key="c" paise={dash.todayCostPaise} bold size={18} />],
    ['Bricks made today', <Text key="t" style={s.big}>{milliToDecimal(dash.todayQtyMilli) || '0'}</Text>],
    ['Present today', <Text key="p" style={s.big}>{dash.presentToday}<Text style={{ color: colors.muted, ...typo.caption }}> of {dash.members}</Text></Text>],
  ];

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Labour & production' }} />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {kpis.map(([k, v]) => (
          <Card key={k} style={{ flexBasis: '48%', flexGrow: 1, padding: spacing.md, gap: 2 }}>
            <Text style={{ color: colors.muted, ...typo.caption }}>{k}</Text>{v}
          </Card>
        ))}
      </View>

      <Row>
        <Button mode="contained" icon="plus" onPress={logWork} style={{ flex: 1.4 }}>Log today&apos;s work</Button>
        <Button mode="contained-tonal" icon="cash" onPress={() => (groups.length ? setDlg({ kind: 'payment' }) : go('/labour/group-form'))} style={{ flex: 1 }}>Pay crew</Button>
      </Row>

      <SectionCard title="Crews" right={<Button compact onPress={() => go('/labour/group-form')}>+ New crew</Button>}>
        {groups.length === 0 ? (
          <EmptyState title="No crews yet" hint="A crew is a team you pay by their work: a rate per brick made, and optionally a rate for loading and unloading." action="Add crew" onAction={() => go('/labour/group-form')} />
        ) : groups.map((g) => (
          <Card key={g.id} onPress={() => go(`/labour/group/${g.id}`)} style={{ padding: spacing.md, gap: 6 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text numberOfLines={1} style={{ ...typo.body, fontWeight: '700', flex: 1 }}>{g.name}{g.isActive ? '' : ' (inactive)'}</Text>
              {g.balancePaise > 0 ? <Chip label={`Pending ${formatINR(g.balancePaise)}`} tone="orange" /> : g.balancePaise < 0 ? <Chip label={`Advance ${formatINR(-g.balancePaise)}`} tone="blue" /> : <Chip label="Settled" tone="green" />}
            </Row>
            <View style={{ gap: 2 }}>
              <Text style={{ color: colors.muted, ...typo.caption }}>Today · {g.presentToday} of {g.memberCount} present</Text>
              {g.todayWork.length === 0 ? <Text style={{ color: colors.muted, ...typo.caption }}>No work logged yet.</Text> : g.todayWork.map((w) => (
                <Text key={w.activity} style={{ ...typo.caption }}>
                  <Text style={{ fontWeight: '700' }}>{ACTIVITY_LABEL[w.activity]}</Text>
                  {` · ${w.labourers} people · ${milliToDecimal(w.quantityMilli)} ${w.unit}`}{w.activity === 'removal' ? '' : ` · ${formatINR(w.costPaise)}`}
                </Text>
              ))}
            </View>
            <Text style={{ color: colors.muted, ...typo.caption }}>Earned {formatINR(g.earnedPaise)} · Paid {formatINR(g.paidPaise)}{g.lastPaymentDate ? ` · last paid ${dmy(g.lastPaymentDate)}` : ''}</Text>
            <Row>
              <Button compact mode="contained-tonal" icon="plus" onPress={() => setDlg({ kind: 'production', groupId: g.id })}>Log work</Button>
              <Button compact mode="contained-tonal" icon="cash" onPress={() => setDlg({ kind: 'payment', groupId: g.id, balance: g.balancePaise })}>Pay</Button>
              <Button compact mode="outlined" icon="book-open-variant" onPress={() => go(`/labour/group/${g.id}`)}>Ledger</Button>
            </Row>
          </Card>
        ))}
      </SectionCard>

      <SectionCard title="Tools">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {tools.map((a) => (
            <Card key={a.label} onPress={a.onPress} style={{ flexBasis: '47%', flexGrow: 1, padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <MaterialCommunityIcons name={a.icon} size={22} color={colors.accentDark} />
              <View style={{ flex: 1 }}>
                <Text style={{ ...typo.body, fontWeight: '700' }} numberOfLines={1}>{a.label}</Text>
                <Text style={{ color: colors.muted, ...typo.caption }} numberOfLines={1}>{a.hint}</Text>
              </View>
            </Card>
          ))}
        </View>
      </SectionCard>

      <SectionCard title="Bricks made">
        <SegmentRow value={period} onChange={setPeriod} options={(Object.keys(RANGE) as Period[]).map((p) => ({ value: p, label: RANGE[p].label }))} />
        <BarChart labels={labels} series={[{ name: 'Production', color: colors.accent, values: points.map((p) => p.qtyMilli) }]} format={fmtQty} />
      </SectionCard>
      <SectionCard title="Labour cost vs payments">
        <BarChart labels={labels} series={[{ name: 'Earned', color: colors.accent, values: points.map((p) => p.costPaise) }, { name: 'Paid', color: colors.orange, values: points.map((p) => p.paidPaise) }]} format={fmtRs} />
      </SectionCard>
      <SectionCard title="Group-wise production">
        <BarChart labels={groups.map((g) => g.name.slice(0, 8))} series={[{ name: 'Earned', color: colors.accent, values: groups.map((g) => g.earnedPaise) }, { name: 'Paid', color: colors.orange, values: groups.map((g) => g.paidPaise) }]} format={fmtRs} />
        <Text style={{ color: colors.muted, ...typo.caption }}>Total earned and paid per group.</Text>
      </SectionCard>
      <SectionCard title="Inventory" right={<Button compact onPress={() => go('/inventory')}>Open</Button>}>
        {stock.length === 0 ? <Text style={{ color: colors.muted }}>No stock-tracked products yet.</Text> : stock.slice(0, 6).map((x) => {
          const low = settings.lowStockMilli > 0 && x.remainingMilli <= settings.lowStockMilli;
          return (
            <Row key={x.id} style={{ justifyContent: 'space-between' }}>
              <Text style={{ flex: 1 }}>{x.name}</Text>
              {low ? <Chip label="Low" tone="red" /> : null}
              <Text style={{ fontWeight: '700', color: x.remainingMilli < 0 ? colors.red : colors.text }}>{milliToDecimal(x.remainingMilli) || '0'} {x.uom}</Text>
            </Row>
          );
        })}
      </SectionCard>
      <ProductionDialog visible={dlg?.kind === 'production'} onDismiss={() => setDlg(null)} groups={allGroups} settings={settings} groupId={dlg?.groupId} />
      <LabourPaymentDialog visible={dlg?.kind === 'payment'} onDismiss={() => setDlg(null)} groups={allGroups} groupId={dlg?.groupId} balancePaise={dlg?.balance} />
    </Screen>
  );
}

const s = { big: { ...typo.headline, color: colors.text } };
