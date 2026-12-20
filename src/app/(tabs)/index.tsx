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
  const { data: s, loading } = useDbQuery((db) => dashboardStats(db));

  if (!s) return <Screen><Loading /></Screen>;
  const max = Math.max(...s.monthly.map((m) => m.totalPaise), 1);

  return (
    <Screen>
      <Row style={{ marginBottom: spacing.md }}>
        <Button mode="contained" icon="plus" onPress={() => router.push('/invoice/new')} style={{ flex: 1 }} contentStyle={{ height: 52 }} labelStyle={{ fontSize: 16 }}>Create invoice</Button>
      </Row>
      <Row style={{ marginBottom: spacing.md }}>
        <Button mode="outlined" icon="account-group-outline" onPress={() => router.push('/(tabs)/customers')} style={{ flex: 1 }}>Customers</Button>
        <Button mode="outlined" icon="export-variant" onPress={() => router.push('/export')} style={{ flex: 1 }}>Export</Button>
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
        <Stat label="Pending payments" value={formatINR(s.pendingPaise, false)} tone={s.pendingPaise ? colors.orange : colors.green} />
      </View>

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
