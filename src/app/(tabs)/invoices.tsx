import React, { useState } from 'react';
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button as PaperButton, IconButton, Menu, Searchbar, Text } from 'react-native-paper';
import { useSession } from '@/state/session';
import { deleteDraft, restoreDraft } from '@/services/invoiceService';
import { Card, Chip, EmptyState, Row, SegmentRow, StatusChip, Money, Fab, useRefreshControl } from '@/ui/components';
import { colors, radius, spacing, typo } from '@/ui/theme';
import { dmy, todayIso, useDbQuery, useUndoable } from '@/ui/hooks';
import { useT } from '@/i18n';
import { listInvoices, listInvoiceYears, type InvoiceListQuery, type InvoiceSort } from '@/repos/queries';
import { financialYearOf } from '@/domain/invoiceNumber';

const FILTERS: { value: NonNullable<InvoiceListQuery['status']>; label: string }[] = [
  { value: 'all', label: 'All' }, { value: 'draft', label: 'Drafts' }, { value: 'unpaid', label: 'Unpaid' }, { value: 'partial', label: 'Partial' },
  { value: 'paid', label: 'Paid' }, { value: 'overdue', label: 'Overdue' }, { value: 'cancelled', label: 'Cancelled' },
];
const SORTS: { value: InvoiceSort; label: string }[] = [
  { value: 'date', label: 'Date' }, { value: 'number', label: 'Number' }, { value: 'customer', label: 'Customer' }, { value: 'total', label: 'Amount' }, { value: 'status', label: 'Status' },
];

export default function Invoices() {
  const t = useT();
  const refreshControl = useRefreshControl();
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const undoable = useUndoable();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<NonNullable<InvoiceListQuery['status']>>('all');
  const [sort, setSort] = useState<InvoiceSort>('date');
  const [desc, setDesc] = useState(true);
  const [archived, setArchived] = useState(false);
  const [sortMenu, setSortMenu] = useState(false);
  const currentYear = financialYearOf(todayIso());
  const [year, setYear] = useState<string>(currentYear);
  const { data: years } = useDbQuery((db) => listInvoiceYears(db), []);
  const yearOptions = [...new Set([currentYear, ...(years ?? [])])].sort().reverse();
  const { data, loading } = useDbQuery((db) => listInvoices(db, { search, status, sort, desc, archived, fiscalYear: year === 'all' ? undefined : year }), [search, status, sort, desc, archived, year]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.md, gap: 4 }}>
        <Searchbar placeholder={t('Search invoices')} value={search} onChangeText={setSearch} style={{ backgroundColor: colors.card, borderRadius: radius.lg }} inputStyle={{ minHeight: 0 }} />
        <SegmentRow horizontal value={year} onChange={setYear} options={[...yearOptions.map((y) => ({ value: y, label: `FY ${y}` })), { value: 'all', label: t('All years') }]} />
        <SegmentRow horizontal value={status} onChange={setStatus} options={FILTERS.map((f) => ({ ...f, label: t(f.label) }))} />
        <Row style={{ justifyContent: 'space-between' }}>
          <Menu visible={sortMenu} onDismiss={() => setSortMenu(false)} anchor={
            <PaperButton compact icon={desc ? 'sort-descending' : 'sort-ascending'} onPress={() => setSortMenu(true)} accessibilityLabel={t('Sort')}>
              {t('Sort')}: {t(SORTS.find((x) => x.value === sort)!.label)}
            </PaperButton>
          }>
            {SORTS.map((o) => <Menu.Item key={o.value} title={t(o.label)} leadingIcon={sort === o.value ? 'check' : undefined}
              onPress={() => { if (sort === o.value) setDesc(!desc); else { setSort(o.value); setDesc(true); } setSortMenu(false); }} />)}
          </Menu>
          <IconButton icon={archived ? 'archive' : 'archive-outline'} mode={archived ? 'contained' : 'contained-tonal'} size={20} onPress={() => setArchived(!archived)} accessibilityLabel={t('Show archived')} />
        </Row>
      </View>
      <FlatList
        refreshControl={refreshControl}
        data={data ?? []}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ padding: spacing.md, paddingBottom: 180, gap: 8 }}
        ListEmptyComponent={loading ? undefined : <EmptyState title={search || status !== 'all' ? t('No matching invoices') : t('No invoices yet')}  />}
        renderItem={({ item: r }) => (
          <Card onPress={() => router.push(r.status === 'draft' ? `/invoice/new?id=${r.id}` : `/invoice/${r.id}`)} style={{ padding: spacing.md }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text numberOfLines={1} style={{ ...typo.body, fontWeight: '700', flex: 1 }}>{r.invoice_number ? `No. ${r.invoice_number}` : 'Draft'}{year === 'all' ? ` · ${r.fiscal_year}` : ''}</Text>
              <Money paise={r.grand_total_paise} bold />
            </Row>
            <Text numberOfLines={1} style={{ marginTop: 2 }}>{r.buyer_name}{r.buyer_id_number ? ` · ${r.buyer_id_number}` : ''}</Text>
            <Text style={{ color: colors.muted, ...typo.caption }}>{dmy(r.invoice_date)}</Text>
            <Row style={{ marginTop: 6, flexWrap: 'wrap' }}>
              <StatusChip status={r.payment_status} />
              {r.status === 'issued' && r.paid_paise > 0 && r.outstanding_paise > 0 ? <Chip label={`Due ₹${(r.outstanding_paise / 100).toLocaleString('en-IN')}`} tone="orange" /> : null}
              {r.sync_status !== 'synced' ? <StatusChip status={r.sync_status} /> : null}
              {r.status === 'draft' ? (
                <IconButton icon="delete-outline" size={18} iconColor={colors.red} accessibilityLabel="Delete draft" style={{ margin: 0, marginLeft: 'auto' }}
                  onPress={() => void undoable(() => deleteDraft(env, r.id), () => restoreDraft(env, r.id), 'Draft deleted')} />
              ) : null}
            </Row>
          </Card>
        )}
      />
      <Fab label={t('New invoice')} onPress={() => router.push('/invoice/new')} tab />
    </View>
  );
}

