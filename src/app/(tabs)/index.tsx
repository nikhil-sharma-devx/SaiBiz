import { localDateIso } from '@/domain/localDate';
import React from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { Text } from 'react-native-paper';
import { ErrorCard, IconBadge, SectionHeader, Skeleton } from '@/ui/kit';
import { ActionTile, Card, Chip, EmptyState, Money, Reveal, Row, Screen, StatusChip } from '@/ui/components';
import { EASE_OUT, colors, layout, radius, shadow, spacing, type, typo } from '@/ui/theme';
import { useDbQuery, dmy } from '@/ui/hooks';
import { dashboardStats } from '@/repos/queries';
import { useSession } from '@/state/session';
import { formatINR } from '@/domain/money';
import { gstPosition, listPurchases, payablesSummary } from '@/repos/purchaseQueries';
import { resolveRange } from '@/export/dateRanges';
import { OwnerMonth } from '@/ui/OwnerMonth';

type Icon = keyof typeof MaterialCommunityIcons.glyphMap;

function Stat({ icon, label, value, tone, onPress }: { icon: Icon; label: string; value: React.ReactNode; tone?: string; onPress?: () => void }) {
  return (
    <Card onPress={onPress} style={{ flexBasis: '47%', flexGrow: 1, padding: spacing.md, gap: 6 }}>
      <IconBadge icon={icon} size={34} tone={tone === colors.red ? 'negative' : tone === colors.green ? 'positive' : 'primary'} />
      <Text style={[type.headline, { color: tone ?? colors.text, fontVariant: ['tabular-nums'] }]}>{value}</Text>
      <Text style={[type.caption, { color: colors.muted }]}>{label}</Text>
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
      <View style={[StyleSheet.absoluteFill, { backgroundColor: active ? colors.accent : colors.border }]} />
    </Animated.View>
  );
}

export default function Dashboard() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= layout.wideBreakpoint;
  const sync = useSession((s) => s.sync);
  const email = useSession((s) => s.email);
  const { data: s, loading, error, reload } = useDbQuery((db) => dashboardStats(db));
  const { data: b } = useDbQuery(async (db) => {
    const today = localDateIso();
    const range = resolveRange('this_month', today);
    const bills = await listPurchases(db, { range, today, archived: 'all' });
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

  if (!s) {
    return (
      <Screen tab>
        {error ? <ErrorCard message="Could not load your dashboard." onRetry={reload} /> : (
          <View style={{ gap: spacing.lg }} accessibilityLabel="Loading dashboard">
            <Skeleton h={168} r={radius.xl} />
            <View style={{ flexDirection: 'row', gap: 10 }}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} h={88} r={radius.lg} style={{ flex: 1 }} />)}</View>
            <Skeleton h={44} /><Skeleton h={44} /><Skeleton h={44} />
          </View>
        )}
      </Screen>
    );
  }
  const max = Math.max(...s.monthly.map((m) => m.totalPaise), 1);

  const insights: string[] = [];
  if (s.overdueCount > 0) insights.push(`${s.overdueCount} overdue customer invoice${s.overdueCount > 1 ? 's' : ''}`);
  if (b && b.pay.overdueBills.length > 0) insights.push(`${b.pay.overdueBills.length} overdue supplier bill${b.pay.overdueBills.length > 1 ? 's' : ''}`);
  if (b && b.gst.input.pending.totalPaise > 0) insights.push(`${formatINR(b.gst.input.pending.totalPaise, false)} purchase GST awaiting ITC check`);

  const top = (
    <>
      <Reveal index={0}>
        <View style={st.hero} accessible accessibilityLabel={`Total billed ${formatINR(s.billedPaise, false)}. Receivable ${formatINR(s.pendingPaise, false)}. GST collected ${formatINR(s.gstPaise, false)}.`}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ color: colors.heroMuted, fontWeight: '500' }}>{hello}{who ? `, ${who}` : ''}</Text>
            <View style={st.syncPill}><View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: syncColor }} /><Text style={{ color: colors.heroText, ...typo.caption, fontWeight: '600' }}>{syncLine}</Text></View>
          </Row>
          <Text style={{ color: colors.heroMuted, ...typo.caption, marginTop: 14 }}>Total billed</Text>
          <Text style={st.heroNum} adjustsFontSizeToFit numberOfLines={1}>{formatINR(s.billedPaise, false)}</Text>
          <Row style={{ marginTop: 14, gap: 10 }}>
            <View style={st.heroMini}><Text style={st.heroMiniLabel}>Receivable</Text><Text style={st.heroMiniVal}>{formatINR(s.pendingPaise, false)}</Text></View>
            <View style={st.heroMini}><Text style={st.heroMiniLabel}>GST collected</Text><Text style={st.heroMiniVal}>{formatINR(s.gstPaise, false)}</Text></View>
          </Row>
        </View>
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
            <Row><MaterialCommunityIcons name="alert-circle-outline" size={18} color={colors.orange} /><Text style={[type.bodyStrong, { color: colors.orange }]}>Needs attention</Text></Row>
            {insights.map((i) => <Text key={i}>{i}</Text>)}
          </Card>
        </Reveal>
      ) : null}
    </>
  );
  const statsBlock = (
      <Reveal index={3} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.lg }}>
        <Stat icon="calendar-today" label="Today" value={s.todayInvoices} />
        <Stat icon="calendar-month-outline" label="This month" value={s.monthInvoices} />
        <Stat icon="cash-plus" label="Taxable" value={formatINR(s.taxablePaise, false)} />
        <Stat icon="file-document-multiple-outline" label="All invoices" value={s.totalInvoices} />
        <Stat icon="cart-arrow-down" label={`Purchases, not costs (${b?.count ?? 0})`} value={formatINR(b?.purchasedPaise ?? 0, false)} onPress={() => router.push('/purchases')} />
        <Stat icon="cash-minus" label="Payables" value={formatINR(b?.pay.outstandingPaise ?? 0, false)} tone={b?.pay.outstandingPaise ? colors.red : colors.green} onPress={() => router.push('/payables')} />
        <Stat icon="percent-outline" label={b && b.gst.netPositionPaise < 0 ? 'GST credit' : 'GST payable'} value={b ? formatINR(Math.abs(b.gst.netPositionPaise), false) : '-'} tone={b && b.gst.netPositionPaise > 0 ? colors.red : colors.green} onPress={() => router.push('/gst')} />
      </Reveal>
  );
  const paymentsBlock = (
      <Reveal index={4} style={{ marginTop: spacing.lg }}>
        <Card>
          <Text style={[type.overline, { color: colors.muted, marginBottom: spacing.sm }]}>Payments</Text>
          <Row style={{ flexWrap: 'wrap' }}>
            <Chip label={`Paid ${s.paidCount}`} tone="green" />
            <Chip label={`Partial ${s.partialCount}`} tone="orange" />
            <Chip label={`Unpaid ${s.unpaidCount}`} tone="blue" />
            <Chip label={`Overdue ${s.overdueCount}`} tone="red" />
          </Row>
        </Card>
      </Reveal>
  );
  const monthlyBlock = (
      <Reveal index={5} style={{ marginTop: spacing.lg }}>
        <Card>
          <Text style={[type.overline, { color: colors.muted, marginBottom: spacing.md }]}>Monthly billing</Text>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 120, gap: 5 }} accessibilityLabel="Monthly billing chart">
            {s.monthly.map((m, i) => (
              <View key={m.month} style={{ flex: 1, justifyContent: 'flex-end', height: '100%' }}>
                <Bar pct={Math.max((m.totalPaise / max) * 100, m.totalPaise ? 5 : 2)} active={m.totalPaise > 0} i={i} />
              </View>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 5, marginTop: 6 }}>
            {s.monthly.map((m) => <Text key={m.month} style={{ flex: 1, textAlign: 'center', fontSize: 10, color: colors.muted }}>{m.label}</Text>)}
          </View>
        </Card>
      </Reveal>
  );
  const recentBlock = (
      <Reveal index={6} style={{ marginTop: spacing.lg, gap: spacing.sm }}>
        <SectionHeader title="Recent" action="See all" onAction={() => router.push('/(tabs)/invoices')} />
        {s.recent.map((r) => (
          <Card key={r.id} onPress={() => router.push(`/invoice/${r.id}`)} style={{ padding: spacing.md }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={type.bodyStrong}>{r.invoice_number ?? 'Draft'}</Text>
              <Money paise={r.grand_total_paise} bold />
            </Row>
            <Row style={{ justifyContent: 'space-between', marginTop: 2 }}>
              <Text style={{ color: colors.muted, flex: 1 }} numberOfLines={1}>{r.buyer_name} · {dmy(r.invoice_date)}</Text>
              <StatusChip status={r.payment_status} />
            </Row>
          </Card>
        ))}
      </Reveal>
  );

  return (
    <Screen tab>
      {wide ? (
        <View style={{ flexDirection: 'row', gap: spacing.lg, alignItems: 'flex-start' }}>
          <View style={{ flex: 1, minWidth: 0 }}>{top}<OwnerMonth />{paymentsBlock}</View>
          <View style={{ flex: 1, minWidth: 0 }}>{statsBlock}{monthlyBlock}{recentBlock}</View>
        </View>
      ) : (<>{top}<OwnerMonth />{statsBlock}{paymentsBlock}{monthlyBlock}{recentBlock}</>)}
    </Screen>
  );
}

const st = StyleSheet.create({
  hero: { borderRadius: radius.xl, padding: spacing.xl, overflow: 'hidden', backgroundColor: colors.accent, ...shadow },
  heroNum: { color: colors.heroText, fontSize: 34, fontWeight: '700', letterSpacing: -0.6, fontVariant: ['tabular-nums'] },
  heroMini: { flex: 1, backgroundColor: colors.heroSoft, borderRadius: radius.md, padding: 12 },
  heroMiniLabel: { color: colors.heroMuted, ...typo.caption },
  heroMiniVal: { color: colors.heroText, ...typo.headline, fontWeight: '700', marginTop: 2, fontVariant: ['tabular-nums'] },
  syncPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.heroSoft, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
});
