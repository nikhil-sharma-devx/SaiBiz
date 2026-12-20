import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Text } from 'react-native-paper';
import { Card, Chip, EmptyState, Loading, Money, Row, Screen, SectionCard, StatusChip } from '@/ui/components';
import { colors, spacing } from '@/ui/theme';
import { useDbQuery, dmy } from '@/ui/hooks';
import { dashboardStats } from '@/repos/queries';
import { useSession } from '@/state/session';
import { formatINR } from '@/domain/money';
import { gstPosition, listPurchases, payablesSummary } from '@/repos/purchaseQueries';
import { resolveRange } from '@/export/dateRanges';

function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: string }) {
  return (
    <View style={{ flexBasis: '47%', flexGrow: 1 }}>
      <Card style={{ padding: spacing.md }}>
        <Text style={{ color: colors.muted, fontSize: 12 }}>{label}</Text>
        <Text style={{ fontSize: 20, fontWeight: '700', color: tone ?? colors.text, marginTop: 2 }}>{value}</Text>
      </Card>
    </View>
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
  const syncLine = !sync.online ? 'Offline: saved on this phone' : s && s.pendingSync > 0 ? `${s.pendingSync} waiting to sync` : 'All changes backed up';

  if (!s) return <Screen><Loading /></Screen>;
  const max = Math.max(...s.monthly.map((m) => m.totalPaise), 1);

  const insights: string[] = [];
  if (s.overdueCount > 0) insights.push(`${s.overdueCount} customer invoice${s.overdueCount > 1 ? 's are' : ' is'} overdue. Send a reminder from Payments.`);
  if (b && b.pay.overdueBills.length > 0) insights.push(`${b.pay.overdueBills.length} supplier bill${b.pay.overdueBills.length > 1 ? 's are' : ' is'} overdue for payment.`);
  if (b && b.gst.input.pending.totalPaise > 0) insights.push(`${formatINR(b.gst.input.pending.totalPaise, false)} of purchase GST this month is still pending verification as ITC.`);

  return (
    <Screen>
      <Row style={{ marginBottom: spacing.md, justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}>
          <Text variant="titleMedium" style={{ color: colors.navy, fontWeight: '700' }}>{hello}{who ? `, ${who}` : ''}</Text>
          <Text style={{ color: colors.muted, fontSize: 12 }}>{syncLine}</Text>
        </View>
      </Row>
      <Row style={{ marginBottom: spacing.md }}>
        <Button mode="contained" icon="plus" onPress={() => router.push('/invoice/new')} style={{ flex: 1 }} contentStyle={{ height: 52 }} labelStyle={{ fontSize: 16 }}>Create invoice</Button>
      </Row>
      <Row style={{ marginBottom: spacing.md }}>
        <Button mode="outlined" icon="account-group-outline" onPress={() => router.push('/(tabs)/customers')} style={{ flex: 1 }}>Customers</Button>
        <Button mode="outlined" icon="export-variant" onPress={() => router.push('/export')} style={{ flex: 1 }}>Export</Button>
      </Row>
      <Row style={{ marginBottom: spacing.md }}>
        <Button mode="outlined" icon="cart-arrow-down" onPress={() => router.push('/purchase-edit')} style={{ flex: 1 }}>New purchase</Button>
        <Button mode="outlined" icon="truck-outline" onPress={() => router.push('/suppliers')} style={{ flex: 1 }}>Suppliers</Button>
      </Row>

      {s.totalInvoices === 0 && !loading ? (
        <Card><EmptyState title="No invoices yet" hint="Create your first invoice. It is saved on this phone immediately and backed up when you are online." action="Create invoice" onAction={() => router.push('/invoice/new')} /></Card>
      ) : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        <Stat label="Total invoices" value={s.totalInvoices} />
        <Stat label="Today" value={s.todayInvoices} />
        <Stat label="This month" value={s.monthInvoices} />
        <Stat label="Pending sync" value={s.pendingSync} tone={s.pendingSync ? colors.orange : colors.green} />
        <Stat label="Total billed" value={formatINR(s.billedPaise, false)} />
        <Stat label="Taxable amount" value={formatINR(s.taxablePaise, false)} />
        <Stat label="GST collected" value={formatINR(s.gstPaise, false)} />
        <Stat label="Receivables (customers owe you)" value={formatINR(s.pendingPaise, false)} tone={s.pendingPaise ? colors.orange : colors.green} />
        <Stat label={`Purchases this month (${b?.count ?? 0})`} value={formatINR(b?.purchasedPaise ?? 0, false)} />
        <Stat label="Payables (you owe suppliers)" value={formatINR(b?.pay.outstandingPaise ?? 0, false)} tone={b?.pay.outstandingPaise ? colors.red : colors.green} />
        <Stat label="Indicative GST position" value={b ? formatINR(Math.abs(b.gst.netPositionPaise), false) : '-'} tone={b && b.gst.netPositionPaise > 0 ? colors.red : colors.green} />
      </View>
      {b ? <Text onPress={() => router.push('/gst')} style={{ color: colors.navy, marginTop: 6 }}>{b.gst.netPositionPaise >= 0 ? 'Payable' : 'Excess credit'} this month, indicative only. Tap for the GST summary.</Text> : null}
      {insights.length > 0 ? (
        <Card style={{ marginTop: spacing.md }}>
          <Text variant="titleSmall" style={{ color: colors.navy, marginBottom: 6 }}>Needs attention</Text>
          {insights.map((i) => <Text key={i} style={{ marginBottom: 4 }}>• {i}</Text>)}
        </Card>
      ) : null}

      <Card style={{ marginTop: spacing.md }}>
        <Text variant="titleSmall" style={{ color: colors.navy, marginBottom: 8 }}>Payment status</Text>
        <Row style={{ flexWrap: 'wrap' }}>
          <Chip label={`Paid ${s.paidCount}`} tone="green" />
          <Chip label={`Partially paid ${s.partialCount}`} tone="orange" />
          <Chip label={`Unpaid ${s.unpaidCount}`} tone="blue" />
          <Chip label={`Overdue ${s.overdueCount}`} tone="red" />
        </Row>
      </Card>

      <Card style={{ marginTop: spacing.md }}>
        <Text variant="titleSmall" style={{ color: colors.navy, marginBottom: 10 }}>Monthly billing (this financial year)</Text>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 120, gap: 4 }} accessibilityLabel="Monthly billing chart">
          {s.monthly.map((m) => (
            <View key={m.month} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
              <View style={{ width: '100%', height: `${Math.max((m.totalPaise / max) * 100, m.totalPaise ? 4 : 1)}%`, backgroundColor: m.totalPaise ? colors.navy : colors.border, borderRadius: 3 }} />
            </View>
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 4, marginTop: 4 }}>
          {s.monthly.map((m) => <Text key={m.month} style={{ flex: 1, textAlign: 'center', fontSize: 9, color: colors.muted }}>{m.label}</Text>)}
        </View>
      </Card>

      <SectionCard title="Recent invoices" right={<Text onPress={() => router.push('/(tabs)/invoices')} style={{ color: colors.navy }}>See all</Text>}>
        {s.recent.length === 0 ? <Text style={{ color: colors.muted }}>Nothing yet.</Text> : s.recent.map((r) => (
          <Card key={r.id} onPress={() => router.push(`/invoice/${r.id}`)} style={{ padding: spacing.md }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700' }}>{r.invoice_number ?? 'Draft'}</Text>
              <Money paise={r.grand_total_paise} bold />
            </Row>
            <Row style={{ justifyContent: 'space-between', marginTop: 2 }}>
              <Text style={{ color: colors.muted, flex: 1 }} numberOfLines={1}>{r.buyer_name} · {dmy(r.invoice_date)}</Text>
              <StatusChip status={r.payment_status} />
            </Row>
          </Card>
        ))}
      </SectionCard>
      {!sync.online ? <Text style={{ color: colors.muted, textAlign: 'center', marginTop: 8 }}>You are offline. Everything still works and will sync later.</Text> : null}
    </Screen>
  );
}
