import React from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Text } from 'react-native-paper';
import { Card, EmptyState, KeyValue, Loading, Money, Row, Screen, SectionCard, StatusChip, Button } from '@/ui/components';
import { colors, spacing, typo } from '@/ui/theme';
import { dmy, useDbQuery } from '@/ui/hooks';
import { getRow } from '@/db/rowStore';
import { listCustomers, listInvoices } from '@/repos/queries';

export default function CustomerDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { data } = useDbQuery(async (db) => {
    const c = await getRow(db, 'customers', id);
    const stats = (await listCustomers(db, '', true)).find((x) => x.id === id);
    const invoices = await listInvoices(db, { customerId: id, archived: 'all' });
    return { c, stats, invoices };
  }, [id]);
  if (!data) return <Screen><Loading /></Screen>;
  const { c, stats, invoices } = data;
  if (!c) return <Screen><EmptyState title="Customer not found" /></Screen>;
  return (
    <Screen>
      <Stack.Screen options={{ title: c.name as string }} />
      <Card style={{ marginBottom: spacing.md }}>
        <Text variant="titleMedium" style={{ fontWeight: '700' }}>{c.name as string}</Text>
        <KeyValue k={c.id_type === 'aadhaar' ? 'Aadhaar' : 'GSTIN'} v={(c.id_number as string) || '—'} />
        <KeyValue k="Phone" v={(c.phone as string) || '—'} />
        <KeyValue k="Address" v={(c.address as string) || '—'} />
        <KeyValue k="State" v={[c.state, c.state_code].filter(Boolean).join(' · ') || '—'} />
        <Row style={{ marginTop: 8 }}>
          <Button mode="outlined" onPress={() => router.push(`/customer/form?id=${id}`)}>Edit</Button>
          <Button mode="outlined" onPress={() => router.push(`/ledger?customerId=${id}`)}>Ledger</Button>
          <Button mode="contained" onPress={() => router.push(`/invoice/new?customerId=${id}`)}>New invoice</Button>
        </Row>
      </Card>
      <Row style={{ marginBottom: spacing.md }}>
        {[['Total billed', stats?.billed_paise ?? 0], ['Received', stats?.paid_paise ?? 0], ['Outstanding', stats?.outstanding_paise ?? 0]].map(([k, v]) => (
          <Card key={k as string} style={{ flex: 1, padding: spacing.sm }}>
            <Text style={{ color: colors.muted, ...typo.caption }}>{k}</Text>
            <Money paise={v as number} bold color={k === 'Outstanding' && (v as number) > 0 ? colors.orange : undefined} />
          </Card>
        ))}
      </Row>
      <SectionCard title={`Invoices (${invoices.length})`}>
        {invoices.length === 0 ? <Text style={{ color: colors.muted }}>No invoices for this customer yet.</Text> : invoices.map((r) => (
          <Card key={r.id} onPress={() => router.push(r.status === 'draft' ? `/invoice/new?id=${r.id}` : `/invoice/${r.id}`)} style={{ padding: spacing.md }}>
            <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontWeight: '700' }}>{r.invoice_number ?? 'Draft'}</Text><Money paise={r.grand_total_paise} bold /></Row>
            <Row style={{ justifyContent: 'space-between' }}><Text style={{ color: colors.muted }}>{dmy(r.invoice_date)}</Text><StatusChip status={r.payment_status} /></Row>
          </Card>
        ))}
      </SectionCard>
    </Screen>
  );
}
