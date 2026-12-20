import React, { useState } from 'react';
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FAB, Searchbar, Text } from 'react-native-paper';
import { Card, Chip, EmptyState, Row, SegmentRow, StatusChip, Money } from '@/ui/components';
import { colors, spacing } from '@/ui/theme';
import { dmy, useDbQuery } from '@/ui/hooks';
import { listInvoices, type InvoiceListQuery, type InvoiceSort } from '@/repos/queries';

const FILTERS: { value: NonNullable<InvoiceListQuery['status']>; label: string }[] = [
  { value: 'all', label: 'All' }, { value: 'draft', label: 'Drafts' }, { value: 'unpaid', label: 'Unpaid' }, { value: 'partial', label: 'Partial' },
  { value: 'paid', label: 'Paid' }, { value: 'overdue', label: 'Overdue' }, { value: 'cancelled', label: 'Cancelled' },
];
const SORTS: { value: InvoiceSort; label: string }[] = [
  { value: 'date', label: 'Date' }, { value: 'number', label: 'Number' }, { value: 'customer', label: 'Customer' }, { value: 'total', label: 'Amount' }, { value: 'status', label: 'Status' },
];

export default function Invoices() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<NonNullable<InvoiceListQuery['status']>>('all');
  const [sort, setSort] = useState<InvoiceSort>('date');
  const [desc, setDesc] = useState(true);
  const [archived, setArchived] = useState(false);
  const { data, loading } = useDbQuery((db) => listInvoices(db, { search, status, sort, desc, archived }), [search, status, sort, desc, archived]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ padding: spacing.md, gap: 8 }}>
        <Searchbar placeholder="Invoice no., customer, GSTIN, item, date…" value={search} onChangeText={setSearch} style={{ backgroundColor: colors.card }} />
        <SegmentRow value={status} onChange={setStatus} options={FILTERS} />
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ color: colors.muted }}>Sort by</Text>
          <Text onPress={() => setDesc(!desc)} style={{ color: colors.navy, fontWeight: '600' }} accessibilityRole="button">{desc ? 'Descending ↓' : 'Ascending ↑'}</Text>
        </Row>
        <SegmentRow value={sort} onChange={setSort} options={SORTS} />
        <Text onPress={() => setArchived(!archived)} style={{ color: colors.navy }} accessibilityRole="button">{archived ? '← Back to active invoices' : 'Show archived'}</Text>
      </View>
      <FlatList
        data={data ?? []}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ padding: spacing.md, paddingBottom: 100, gap: 8 }}
        ListEmptyComponent={loading ? undefined : <EmptyState title={search || status !== 'all' ? 'No matching invoices' : 'No invoices yet'} hint={search || status !== 'all' ? 'Try a different search or filter.' : 'Tap + to create your first invoice.'} />}
        renderItem={({ item: r }) => (
          <Card onPress={() => router.push(r.status === 'draft' ? `/invoice/new?id=${r.id}` : `/invoice/${r.id}`)} style={{ padding: spacing.md }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700', fontSize: 15 }}>{r.invoice_number ?? 'Draft'}</Text>
              <Money paise={r.grand_total_paise} bold />
            </Row>
            <Text numberOfLines={1} style={{ marginTop: 2 }}>{r.buyer_name}{r.buyer_id_number ? ` · ${r.buyer_id_number}` : ''}</Text>
            <Text style={{ color: colors.muted, fontSize: 12 }}>{dmy(r.invoice_date)} · Taxable {(r.taxable_paise / 100).toLocaleString('en-IN')} · GST {(r.gst_paise / 100).toLocaleString('en-IN')}</Text>
            <Row style={{ marginTop: 6, flexWrap: 'wrap' }}>
              <StatusChip status={r.payment_status} />
              {r.status === 'issued' && r.paid_paise > 0 ? <Chip label={`Paid ₹${(r.paid_paise / 100).toLocaleString('en-IN')}`} tone="green" /> : null}
              {r.status === 'issued' && r.outstanding_paise > 0 ? <Chip label={`Due ₹${(r.outstanding_paise / 100).toLocaleString('en-IN')}`} tone="orange" /> : null}
              <StatusChip status={r.sync_status} />
            </Row>
          </Card>
        )}
      />
      <FAB icon="plus" label="New invoice" onPress={() => router.push('/invoice/new')} style={{ position: 'absolute', right: 16, bottom: 16, backgroundColor: colors.navy }} color="#fff" />
    </View>
  );
}

