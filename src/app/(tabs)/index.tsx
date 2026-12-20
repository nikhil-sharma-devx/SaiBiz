import React from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { Text } from 'react-native-paper';
import { ActionTile, Card, Chip, EmptyState, Loading, Money, Reveal, Row, Screen, StatusChip } from '@/ui/components';
import { EASE_OUT, colors, gradients, radius, shadow, spacing } from '@/ui/theme';
import { useDbQuery, dmy } from '@/ui/hooks';
import { dashboardStats } from '@/repos/queries';
import { useSession } from '@/state/session';
import { formatINR } from '@/domain/money';
import { gstPosition, listPurchases, payablesSummary } from '@/repos/purchaseQueries';
import { resolveRange } from '@/export/dateRanges';

type Icon = keyof typeof MaterialCommunityIcons.glyphMap;

function Stat({ icon, label, value, tone, onPress }: { icon: Icon; label: string; value: React.ReactNode; tone?: string; onPress?: () => void }) {
  return (
    <Card onPress={onPress} style={{ flexBasis: '47%', flexGrow: 1, padding: spacing.md, gap: 6 }}>
      <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: colors.blueBg, alignItems: 'center', justifyContent: 'center' }}>
        <MaterialCommunityIcons name={icon} size={19} color={tone ?? colors.accentDark} />
      </View>
      <Text style={{ fontSize: 19, fontWeight: '800', color: tone ?? colors.text }}>{value}</Text>
      <Text style={{ color: colors.muted, fontSize: 12 }}>{label}</Text>
    </Card>
  );
}

/** Bar that grows from its base on mount (transform only, UI thread). */
function Bar({ pct, active, i }: { pct: number; active: boolean; i: number }) {
  const reduced = useReducedMotion();
  const g = useSharedValue(reduced ? 1 : 0.02);
  React.useEffect(() => { if (!reduced) g.set(withDelay(i * 35, withTiming(1, { duration: 420, easing: EASE_OUT }))); }, [g, i, reduced]);
  const a = useAnimatedStyle(() => ({ transform: [{ scaleY: g.get() }] }));
  return (
    <Animated.View style={[{ width: '100%', height: `${pct}%`, borderRadius: 6, overflow: 'hidden', transformOrigin: 'bottom' }, a]}>
      {active ? <LinearGradient colors={gradients.cyan} style={StyleSheet.absoluteFill} /> : <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.border }]} />}
    </Animated.View>
  );
}

export default function Dashboard() {
  const router = useRouter();
  const sync = useSession((s) => s.sync);
  const email = useSession((s) => s.email);
  const { data: s, loading } = useDbQuery((db) => dashboardStats(db));
  const { data: b } = useDbQuery(async (db) => {
    const today = new Date().toISOString().slice(0, 10);
    const range = resolveRange('this_month', today);
    const bills = await listPurchases(db, { range, today });
    return {
      count: bills.length, purchasedPaise: bills.reduce((a, x) => a + Number(x.grand_total_paise), 0),
      pay: await payablesSummary(db, today), gst: await gstPosition(db, range),
    };
  });
  const hour = new Date().getHours();
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const who = email ? email.split('@')[0] : '';
  const syncLine = !sync.online ? 'Offline' : s && s.pendingSync > 0 ? `${s.pendingSync} to sync` : 'Backed up';
  const syncColor = !sync.online ? colors.orange : s && s.pendingSync > 0 ? colors.orange : colors.green;

  if (!s) return <Screen tab><Loading /></Screen>;
  const max = Math.max(...s.monthly.map((m) => m.totalPaise), 1);

  const insights: string[] = [];
  if (s.overdueCount > 0) insights.push(`${s.overdueCount} overdue customer invoice${s.overdueCount > 1 ? 's' : ''}`);
  if (b && b.pay.overdueBills.length > 0) insights.push(`${b.pay.overdueBills.length} overdue supplier bill${b.pay.overdueBills.length > 1 ? 's' : ''}`);
  if (b && b.gst.input.pending.totalPaise > 0) insights.push(`${formatINR(b.gst.input.pending.totalPaise, false)} purchase GST awaiting ITC check`);

  return (
    <Screen tab>
      <Reveal index={0}>
        <LinearGradient colors={gradients.hero} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={st.hero}>
          <View style={st.orbA} /><View style={st.orbB} />
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ color: '#c7cffa', fontWeight: '600' }}>{hello}{who ? `, ${who}` : ''}</Text>
            <View style={st.syncPill}><View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: syncColor }} /><Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>{syncLine}</Text></View>
          </Row>
          <Text style={{ color: '#9fb0ee', fontSize: 12, marginTop: 14 }}>Total billed</Text>
          <Text style={st.heroNum} adjustsFontSizeToFit numberOfLines={1}>{formatINR(s.billedPaise, false)}</Text>
          <Row style={{ marginTop: 14, gap: 10 }}>
            <View style={st.heroMini}><Text style={st.heroMiniLabel}>Receivable</Text><Text style={st.heroMiniVal}>{formatINR(s.pendingPaise, false)}</Text></View>
            <View style={st.heroMini}><Text style={st.heroMiniLabel}>GST collected</Text><Text style={st.heroMiniVal}>{formatINR(s.gstPaise, false)}</Text></View>
          </Row>
        </LinearGradient>
      </Reveal>

      <Reveal index={1} style={{ marginTop: spacing.lg }}>
        <Row style={{ gap: 10 }}>
          <ActionTile primary icon="plus" label="Invoice" onPress={() => router.push('/invoice/new')} />
          <ActionTile icon="cart-arrow-down" label="Purchase" onPress={() => router.push('/purchase-edit')} />
          <ActionTile icon="account-group-outline" label="Customers" onPress={() => router.push('/(tabs)/customers')} />
          <ActionTile icon="export-variant" label="Export" onPress={() => router.push('/export')} />
        </Row>
      </Reveal>

      {s.totalInvoices === 0 && !loading ? (
        <Reveal index={2} style={{ marginTop: spacing.lg }}><Card><EmptyState title="No invoices yet" action="Create invoice" onAction={() => router.push('/invoice/new')} /></Card></Reveal>
      ) : null}

      {insights.length > 0 ? (
        <Reveal index={2} style={{ marginTop: spacing.lg }}>
          <Card style={{ padding: spacing.md, borderColor: colors.orange + '55', gap: 6 }}>
            <Row><MaterialCommunityIcons name="alert-circle-outline" size={18} color={colors.orange} /><Text style={{ fontWeight: '800', color: colors.orange }}>Needs attention</Text></Row>
            {insights.map((i) => <Text key={i}>{i}</Text>)}
          </Card>
        </Reveal>
      ) : null}

      <Reveal index={3} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.lg }}>
        <Stat icon="calendar-today" label="Today" value={s.todayInvoices} />
        <Stat icon="calendar-month-outline" label="This month" value={s.monthInvoices} />
        <Stat icon="cash-plus" label="Taxable" value={formatINR(s.taxablePaise, false)} />
        <Stat icon="file-document-multiple-outline" label="All invoices" value={s.totalInvoices} />
        <Stat icon="cart-arrow-down" label={`Purchases (${b?.count ?? 0})`} value={formatINR(b?.purchasedPaise ?? 0, false)} onPress={() => router.push('/purchases')} />
        <Stat icon="cash-minus" label="Payables" value={formatINR(b?.pay.outstandingPaise ?? 0, false)} tone={b?.pay.outstandingPaise ? colors.red : colors.green} onPress={() => router.push('/payables')} />
        <Stat icon="percent-outline" label={b && b.gst.netPositionPaise < 0 ? 'GST credit' : 'GST payable'} value={b ? formatINR(Math.abs(b.gst.netPositionPaise), false) : '-'} tone={b && b.gst.netPositionPaise > 0 ? colors.red : colors.green} onPress={() => router.push('/gst')} />
      </Reveal>

      <Reveal index={4} style={{ marginTop: spacing.lg }}>
        <Card>
          <Text variant="titleSmall" style={{ fontWeight: '800', marginBottom: 8 }}>Payments</Text>
          <Row style={{ flexWrap: 'wrap' }}>
            <Chip label={`Paid ${s.paidCount}`} tone="green" />
            <Chip label={`Partial ${s.partialCount}`} tone="orange" />
            <Chip label={`Unpaid ${s.unpaidCount}`} tone="blue" />
            <Chip label={`Overdue ${s.overdueCount}`} tone="red" />
          </Row>
        </Card>
      </Reveal>

      <Reveal index={5} style={{ marginTop: spacing.lg }}>
        <Card>
          <Text variant="titleSmall" style={{ fontWeight: '800', marginBottom: 12 }}>Monthly billing</Text>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 120, gap: 5 }} accessibilityLabel="Monthly billing chart">
            {s.monthly.map((m, i) => (
              <View key={m.month} style={{ flex: 1, justifyContent: 'flex-end', height: '100%' }}>
                <Bar pct={Math.max((m.totalPaise / max) * 100, m.totalPaise ? 5 : 2)} active={m.totalPaise > 0} i={i} />
              </View>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 5, marginTop: 6 }}>
            {s.monthly.map((m) => <Text key={m.month} style={{ flex: 1, textAlign: 'center', fontSize: 9, color: colors.muted }}>{m.label}</Text>)}
          </View>
        </Card>
      </Reveal>

      <Reveal index={6} style={{ marginTop: spacing.lg, gap: 10 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="titleSmall" style={{ fontWeight: '800' }}>Recent</Text>
          <Text onPress={() => router.push('/(tabs)/invoices')} style={{ color: colors.accentDark, fontWeight: '700' }}>See all</Text>
        </Row>
        {s.recent.map((r) => (
          <Card key={r.id} onPress={() => router.push(`/invoice/${r.id}`)} style={{ padding: spacing.md }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '800' }}>{r.invoice_number ?? 'Draft'}</Text>
              <Money paise={r.grand_total_paise} bold />
            </Row>
            <Row style={{ justifyContent: 'space-between', marginTop: 2 }}>
              <Text style={{ color: colors.muted, flex: 1 }} numberOfLines={1}>{r.buyer_name} · {dmy(r.invoice_date)}</Text>
              <StatusChip status={r.payment_status} />
            </Row>
          </Card>
        ))}
      </Reveal>
    </Screen>
  );
}

const st = StyleSheet.create({
  hero: { borderRadius: 26, padding: 20, overflow: 'hidden', ...shadow, shadowColor: '#0a1033', shadowOpacity: 0.35 },
  orbA: { position: 'absolute', width: 190, height: 190, borderRadius: 95, backgroundColor: '#6d5efc55', right: -50, top: -70 },
  orbB: { position: 'absolute', width: 120, height: 120, borderRadius: 60, backgroundColor: '#22d3ee33', left: -30, bottom: -50 },
  heroNum: { color: '#fff', fontSize: 38, fontWeight: '800', letterSpacing: -0.5 },
  heroMini: { flex: 1, backgroundColor: '#ffffff1c', borderRadius: radius.md, padding: 12, borderWidth: 1, borderColor: '#ffffff22' },
  heroMiniLabel: { color: '#b3c0f5', fontSize: 11 },
  heroMiniVal: { color: '#fff', fontWeight: '800', fontSize: 16, marginTop: 2 },
  syncPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#ffffff1f', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
});
