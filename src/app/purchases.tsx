import React, { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Chip as PaperChip, FAB, Searchbar, Text } from 'react-native-paper';
import { Card, Chip, EmptyState, KeyValue, Money, Row, Screen, SectionCard, SegmentRow } from '@/ui/components';
import { ExportBar } from '@/ui/ExportBar';
import { colors, spacing } from '@/ui/theme';
import { dmy, todayIso, useDbQuery } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { listPurchases, type PurchaseListQuery } from '@/repos/purchaseQueries';
import { PRESET_LABELS, resolveRange, type RangePreset } from '@/export/dateRanges';
import { generateReportPdf, generateTableXlsx } from '@/export/actions';
import { purchaseRegisterSheet, purchaseRegisterTable } from '@/export/purchaseReports';
import { formatINR } from '@/domain/money';

const PRESETS: RangePreset[] = ['this_month', 'last_month', 'this_fy', 'last_fy'];
type Pay = NonNullable<PurchaseListQuery['paymentStatus']>;
type Itc = NonNullable<PurchaseListQuery['itc']>;
const PAY: { value: Pay; label: string }[] = [{ value: 'all', label: 'All' }, { value: 'unpaid', label: 'Unpaid' }, { value: 'partial', label: 'Part paid' }, { value: 'overdue', label: 'Overdue' }, { value: 'paid', label: 'Paid' }];
const ITC: { value: Itc; label: string }[] = [{ value: 'all', label: 'Any ITC' }, { value: 'eligible', label: 'Eligible' }, { value: 'pending', label: 'Pending' }, { value: 'ineligible', label: 'Ineligible' }, { value: 'claimed', label: 'Claimed' }];
const SORTS: { value: NonNullable<PurchaseListQuery['sort']>; label: string }[] = [{ value: 'date', label: 'Date' }, { value: 'supplier', label: 'Supplier' }, { value: 'total', label: 'Amount' }, { value: 'bill', label: 'Bill no.' }];
const payTone = (s: string) => (s === 'paid' ? 'green' : s === 'overdue' ? 'red' : s === 'partial' ? 'orange' : 'gray') as 'green' | 'red' | 'orange' | 'gray';

export default function Purchases() {
  const router = useRouter();
  const companyId = useSession((s) => s.companyId)!;
  const env = useSession((s) => s.env)!;
  const [preset, setPreset] = useState<RangePreset>('this_month');
  const [q, setQ] = useState('');
  const [pay, setPay] = useState<Pay>('all');
  const [itc, setItc] = useState<Itc>('all');
  const [sort, setSort] = useState<NonNullable<PurchaseListQuery['sort']>>('date');
  const [drafts, setDrafts] = useState(false);
  const range = useMemo(() => resolveRange(preset, todayIso()), [preset]);
  const { data } = useDbQuery((db) => listPurchases(db, { range, search: q, paymentStatus: pay, itc, sort, includeDrafts: drafts, includeCancelled: false, today: todayIso() }), [preset, q, pay, itc, sort, drafts]);
  const rows = data ?? [];
  const finalized = rows.filter((r) => r.status === 'finalized');
  const total = finalized.reduce((a, r) => a + Number(r.grand_total_paise), 0);
  const owed = finalized.reduce((a, r) => a + r.outstanding_paise, 0);
  const name = `Purchases_${range.from}_${range.to}`;

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <Stack.Screen options={{ title: 'Purchases' }} />
        <SegmentRow value={preset} onChange={setPreset} options={PRESETS.map((p) => ({ value: p, label: PRESET_LABELS[p] }))} />
        <Searchbar placeholder="Search supplier, bill no., GSTIN, item" value={q} onChangeText={setQ} style={{ marginVertical: spacing.md }} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: 8 }}>
          {PAY.map((o) => <PaperChip key={o.value} selected={pay === o.value} onPress={() => setPay(o.value)}>{o.label}</PaperChip>)}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: 8 }}>
          {ITC.map((o) => <PaperChip key={o.value} selected={itc === o.value} onPress={() => setItc(o.value)}>{o.label}</PaperChip>)}
          <PaperChip selected={drafts} onPress={() => setDrafts(!drafts)}>Show drafts</PaperChip>
        </ScrollView>
        <Text style={{ fontSize: 12, color: colors.muted, marginBottom: 4 }}>Sort by</Text>
        <SegmentRow value={sort} onChange={setSort} options={SORTS} />

        <Card style={{ marginVertical: spacing.md }}>
          <KeyValue k={`Bills (${finalized.length})`} v={<Money paise={total} bold />} />
          <KeyValue k="Still to pay" v={<Money paise={owed} bold color={owed > 0 ? colors.red : colors.text} />} />
        </Card>

        {rows.length === 0 ? <EmptyState title="No purchases found" hint="Change the filters, or record a supplier bill." action="New purchase" onAction={() => router.push('/purchase-edit')} /> : rows.map((r) => (
          <Card key={String(r.id)} onPress={() => router.push({ pathname: '/purchase/[id]', params: { id: String(r.id) } })} style={{ marginBottom: 8 }}>
            <Row>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700' }}>{String(r.supplier_name)}</Text>
                <Text style={{ color: colors.muted, fontSize: 12 }}>{`Bill ${r.supplier_invoice_no ?? '(none)'} · ${dmy(r.purchase_date as string)}`}</Text>
                <View style={{ flexDirection: 'row', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                  {r.status === 'draft' ? <Chip label="Draft" tone="gray" /> : <Chip label={r.payment_status} tone={payTone(r.payment_status)} />}
                  {Number(r.itc_pending_paise) > 0 ? <Chip label="ITC pending" tone="orange" /> : null}
                  {Number(r.itc_eligible_paise) > 0 ? <Chip label="ITC eligible" tone="green" /> : null}
                </View>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Money paise={Number(r.grand_total_paise)} bold />
                {r.outstanding_paise > 0 ? <Text style={{ color: colors.red, fontSize: 12 }}>Owe {formatINR(r.outstanding_paise)}</Text> : null}
              </View>
            </Row>
          </Card>
        ))}

        {finalized.length > 0 ? (
          <SectionCard title="Export purchase register">
            <ExportBar message={`Purchase register ${dmy(range.from)} to ${dmy(range.to)}: ${finalized.length} bills, ${formatINR(total)}`}
              makePdf={async () => [await generateReportPdf(env.db, companyId, purchaseRegisterTable(finalized, range), name)]}
              makeXlsx={() => generateTableXlsx([purchaseRegisterSheet(finalized)], name)} />
          </SectionCard>
        ) : null}
      </Screen>
      <FAB icon="plus" label="Purchase" style={{ position: 'absolute', right: 16, bottom: 16 }} onPress={() => router.push('/purchase-edit')} />
    </View>
  );
}
