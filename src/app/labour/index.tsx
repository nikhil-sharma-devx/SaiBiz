import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Stack, useRouter, type Href } from 'expo-router';
import { Button, Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Card, Chip, EmptyState, Loading, Money, Row, Screen, SectionCard, SegmentRow } from '@/ui/components';
import { BarChart } from '@/ui/charts';
import { LabourPaymentDialog, ProductionDialog } from '@/ui/labourDialogs';
import { colors, spacing } from '@/ui/theme';
import { dmy, todayIso, useDbQuery } from '@/ui/hooks';
import { getOpsSettings } from '@/services/opsSettings';
import { groupSummaries, labourDashboard, trend, listGroups, type Period } from '@/repos/labourQueries';
import { stockLevels } from '@/repos/queries';
import { addDaysIso } from '@/domain/labourLedger';
import { formatINR, milliToDecimal } from '@/domain/money';

const RANGE: Record<Period, { days: number; label: string }> = { day: { days: 13, label: 'Daily' }, week: { days: 83, label: 'Weekly' }, month: { days: 364, label: 'Monthly' } };
const fmtQty = (v: number) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(v % 1_000_000 ? 1 : 0)}k` : `${Math.round(v / 1000)}`);
const fmtRs = (v: number) => (v >= 10_000_000 ? `₹${Math.round(v / 100_000) / 10}k` : `₹${Math.round(v / 100)}`);

export default function LabourHub() {
  const router = useRouter();
  const today = todayIso();
  const [period, setPeriod] = useState<Period>('day');
  const [dlg, setDlg] = useState<{ kind: 'production' | 'payment'; groupId?: string; balance?: number } | null>(null);
  const { data } = useDbQuery(async (db) => {
    const from = addDaysIso(today, -RANGE[period].days);
    return {
      dash: await labourDashboard(db, today), groups: await groupSummaries(db, today, false), allGroups: await listGroups(db, true), settings: await getOpsSettings(db),
      points: await trend(db, from, today, period), stock: await stockLevels(db),
    };
  }, [period]);

  const labels = useMemo(() => data?.points.map((p) => p.label) ?? [], [data]);
  if (!data) return <Screen><Loading /></Screen>;
  const { dash, groups, allGroups, settings, points, stock } = data;

  const go = (href: Href) => router.push(href);
  const actions: { icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; onPress: () => void }[] = [
    { icon: 'wall', label: 'Add production', onPress: () => (groups.length ? setDlg({ kind: 'production' }) : go('/labour/group-form')) },
    { icon: 'clipboard-check-outline', label: 'Mark attendance', onPress: () => go('/labour/attendance') },
    { icon: 'cash-plus', label: 'Record payment', onPress: () => (groups.length ? setDlg({ kind: 'payment' }) : go('/labour/group-form')) },
    { icon: 'account-plus-outline', label: 'Add member', onPress: () => go('/labour/members') },
    { icon: 'account-group-outline', label: 'Add group', onPress: () => go('/labour/group-form') },
    { icon: 'warehouse', label: 'Adjust inventory', onPress: () => go('/inventory') },
    { icon: 'chart-box-outline', label: 'Reports', onPress: () => go('/labour/reports') },
    { icon: 'cog-outline', label: 'Settings', onPress: () => go('/labour/settings') },
  ];

  const cards: [string, React.ReactNode][] = [
    ['Active groups', <Text key="a" style={s.big}>{dash.activeGroups}</Text>],
    ['Labour members', <Text key="m" style={s.big}>{dash.members}</Text>],
    ['Present today', <Text key="p" style={s.big}>{dash.presentToday}</Text>],
    ["Today's production", <Text key="t" style={s.big}>{milliToDecimal(dash.todayQtyMilli) || '0'}</Text>],
    ["Today's labour cost", <Money key="c" paise={dash.todayCostPaise} bold size={18} />],
    ['To pay (pending)', <Money key="o" paise={dash.outstandingPaise} bold size={18} color={dash.outstandingPaise ? colors.orange : colors.text} />],
    ['Advance given', <Money key="v" paise={dash.advancePaise} bold size={18} color={dash.advancePaise ? colors.accent : colors.text} />],
    ['Stock in hand', <Text key="s" style={s.big}>{milliToDecimal(dash.stockMilli) || '0'}</Text>],
  ];

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Labour & production' }} />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: spacing.md }}>
        {cards.map(([k, v]) => (
          <Card key={k} style={{ flexBasis: '48%', flexGrow: 1, padding: spacing.md, gap: 2 }}>
            <Text style={{ color: colors.muted, fontSize: 11 }}>{k}</Text>{v}
          </Card>
        ))}
      </View>

      <SectionCard title="Quick actions">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {actions.map((a) => (
            <Card key={a.label} onPress={a.onPress} style={{ flexBasis: '23%', flexGrow: 1, minWidth: 74, padding: spacing.sm, alignItems: 'center', gap: 4 }}>
              <MaterialCommunityIcons name={a.icon} size={22} color={colors.accentDark} />
              <Text style={{ fontSize: 11, fontWeight: '700', textAlign: 'center' }} numberOfLines={2}>{a.label}</Text>
            </Card>
          ))}
        </View>
      </SectionCard>

      <SectionCard title="Labour groups" right={<Button compact onPress={() => go('/labour/group-form')}>+ Group</Button>}>
        {groups.length === 0 ? (
          <EmptyState title="No labour groups yet" hint="A group is a contractor or team you pay by what they produce, for example ₹0.80 per brick." action="Add labour group" onAction={() => go('/labour/group-form')} />
        ) : groups.map((g) => (
          <Card key={g.id} onPress={() => go(`/labour/group/${g.id}`)} style={{ padding: spacing.md, gap: 4 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '800', fontSize: 15, flex: 1 }}>{g.name}</Text>
              {g.balancePaise > 0 ? <Chip label={`Pending ${formatINR(g.balancePaise)}`} tone="orange" /> : g.balancePaise < 0 ? <Chip label={`Advance ${formatINR(-g.balancePaise)}`} tone="blue" /> : <Chip label="Settled" tone="green" />}
            </Row>
            <Text style={{ color: colors.muted, fontSize: 12 }}>
              {g.presentToday} of {g.memberCount} present · today {milliToDecimal(g.todayQtyMilli) || 0} {g.unit} ({formatINR(g.todayCostPaise)})
            </Text>
            <Text style={{ color: colors.muted, fontSize: 12 }}>Earned {formatINR(g.earnedPaise)} · Paid {formatINR(g.paidPaise)}{g.lastPaymentDate ? ` · last paid ${dmy(g.lastPaymentDate)}` : ''}</Text>
            <Row style={{ marginTop: 4 }}>
              <Button compact mode="contained-tonal" icon="cash" onPress={() => setDlg({ kind: 'payment', groupId: g.id, balance: g.balancePaise })}>Pay</Button>
              <Button compact mode="outlined" icon="book-open-variant" onPress={() => go(`/labour/group/${g.id}`)}>Ledger</Button>
            </Row>
          </Card>
        ))}
      </SectionCard>

      <SectionCard title="Production trend">
        <SegmentRow value={period} onChange={setPeriod} options={(Object.keys(RANGE) as Period[]).map((p) => ({ value: p, label: RANGE[p].label }))} />
        <BarChart labels={labels} series={[{ name: 'Production', color: colors.accent, values: points.map((p) => p.qtyMilli) }]} format={fmtQty} />
      </SectionCard>
      <SectionCard title="Labour cost vs payments">
        <BarChart labels={labels} series={[{ name: 'Earned', color: colors.accent, values: points.map((p) => p.costPaise) }, { name: 'Paid', color: colors.orange, values: points.map((p) => p.paidPaise) }]} format={fmtRs} />
      </SectionCard>
      <SectionCard title="Group-wise production">
        <BarChart labels={groups.map((g) => g.name.slice(0, 8))} series={[{ name: 'Earned', color: colors.accent, values: groups.map((g) => g.earnedPaise) }, { name: 'Paid', color: colors.orange, values: groups.map((g) => g.paidPaise) }]} format={fmtRs} />
        <Text style={{ color: colors.muted, fontSize: 11 }}>Total earned and paid per group.</Text>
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
      <Row>
        <Button mode="outlined" icon="account-multiple-outline" onPress={() => go('/labour/members')} style={{ flex: 1 }}>Members</Button>
        <Button mode="outlined" icon="wall" onPress={() => go('/labour/production')} style={{ flex: 1 }}>Production log</Button>
      </Row>

      <ProductionDialog visible={dlg?.kind === 'production'} onDismiss={() => setDlg(null)} groups={allGroups} settings={settings} groupId={dlg?.groupId} />
      <LabourPaymentDialog visible={dlg?.kind === 'payment'} onDismiss={() => setDlg(null)} groups={allGroups} groupId={dlg?.groupId} balancePaise={dlg?.balance} />
    </Screen>
  );
}

const s = { big: { fontSize: 20, fontWeight: '800' as const, color: colors.text } };
