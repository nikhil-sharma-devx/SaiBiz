import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Stack } from 'expo-router';
import { Checkbox, Text, TextInput } from 'react-native-paper';
import { Card, KeyValue, Loading, Money, Row, Screen, SectionCard, SegmentRow, StatusChip } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { ExportBar } from '@/ui/ExportBar';
import { colors, spacing, typo } from '@/ui/theme';
import { dmy, todayIso, useDbQuery } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { PRESET_LABELS, resolveRange, type RangePreset } from '@/export/dateRanges';
import { queryExportInvoices, summarize, type ExportFilter } from '@/export/exportData';
import { generateInvoicePdfs, generateInvoiceXlsx } from '@/export/actions';
import { formatINR } from '@/domain/money';
import type { CopyKind } from '@/export/invoiceHtml';
import { financialYearOf } from '@/domain/invoiceNumber';

type Mode = 'preset' | 'numbers' | 'selected';
const PRESETS = Object.keys(PRESET_LABELS) as RangePreset[];

export default function ExportCenter() {
  const env = useSession((s) => s.env)!;
  const companyId = useSession((s) => s.companyId)!;
  const [mode, setMode] = useState<Mode>('preset');
  const [preset, setPreset] = useState<RangePreset>('this_month');
  const [custom, setCustom] = useState({ from: todayIso(), to: todayIso() });
  const [fy, setFy] = useState(financialYearOf(todayIso()));
  const [seqFrom, setSeqFrom] = useState('');
  const [seqTo, setSeqTo] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [copies, setCopies] = useState<'original' | 'both' | 'duplicate'>('original');
  const [cancelled, setCancelled] = useState(false);

  const filter: ExportFilter | null = useMemo(() => {
    try {
      if (mode === 'preset') { const r = resolveRange(preset, todayIso(), preset === 'custom' ? custom : undefined); return { ...r, includeCancelled: cancelled }; }
      if (mode === 'numbers') {
        if ((seqFrom && !/^\d+\$/.test(seqFrom)) || (seqTo && !/^\d+\$/.test(seqTo))) return null;
        return { fiscalYear: fy, seqFrom: seqFrom ? Number(seqFrom) : undefined, seqTo: seqTo ? Number(seqTo) : undefined, includeCancelled: cancelled };
      }
      return { invoiceIds: [...picked], includeCancelled: cancelled };
    } catch { return null; }
  }, [mode, preset, custom, fy, seqFrom, seqTo, picked, cancelled]);

  // Candidate list used by "selected" mode: every issued invoice (small projection).
  const { data: all } = useDbQuery((db) => queryExportInvoices(db, { includeCancelled: true }), []);
  const { data: list, loading } = useDbQuery(async (db) => (filter ? queryExportInvoices(db, filter) : []), [JSON.stringify(filter)]);
  const sum = useMemo(() => summarize(list ?? []), [list]);
  const copyKinds: CopyKind[] = copies === 'both' ? ['original', 'duplicate'] : [copies];
  const name = mode === 'preset' ? `Invoices_${(filter?.from ?? '')}_to_${filter?.to ?? ''}` : mode === 'numbers' ? `Invoices_${fy}_${seqFrom || 'first'}-${seqTo || 'last'}` : 'Invoices_selected';

  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const empty = !list || list.length === 0;

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Export Center' }} />
      <SectionCard title="1 · What to export">
        <SegmentRow value={mode} onChange={setMode} options={[{ value: 'preset', label: 'By date' }, { value: 'numbers', label: 'Invoice no. range' }, { value: 'selected', label: 'Pick invoices' }]} />
        {mode === 'preset' ? (
          <>
            <SegmentRow value={preset} onChange={setPreset} options={PRESETS.map((p) => ({ value: p, label: PRESET_LABELS[p] }))} />
            {preset === 'custom' ? (
              <Row><View style={{ flex: 1 }}><DateField label="From" value={custom.from} onChange={(v) => setCustom({ ...custom, from: v })} /></View><View style={{ flex: 1 }}><DateField label="To" value={custom.to} onChange={(v) => setCustom({ ...custom, to: v })} /></View></Row>
            ) : filter?.from ? <Text style={{ color: colors.muted }}>{dmy(filter.from)} to {dmy(filter.to)}</Text> : null}
          </>
        ) : null}
        {mode === 'numbers' ? (
          <>
            <TextInput mode="outlined" dense label="Financial year (e.g. 2026-27)" value={fy} onChangeText={setFy} />
            <Row>
              <TextInput mode="outlined" dense label="From invoice no. (sequence)" value={seqFrom} onChangeText={setSeqFrom} keyboardType="number-pad" style={{ flex: 1 }} />
              <TextInput mode="outlined" dense label="To" value={seqTo} onChangeText={setSeqTo} keyboardType="number-pad" style={{ flex: 1 }} />
            </Row>
            {filter === null ? <Text style={{ color: colors.red, ...typo.caption }}>Use whole numbers only, for example 12 to 30.</Text> : null}
          </>
        ) : null}
        {mode === 'selected' ? (
          <View>
            <Text style={{ color: colors.muted, marginBottom: 4 }}>{(all ?? []).filter((f) => picked.has(f.invoice.id as string) && (cancelled || f.invoice.status !== 'cancelled')).length} selected</Text>
            {(all ?? []).filter((f) => cancelled || f.invoice.status !== 'cancelled').reverse().map((f) => (
              <Pressable key={f.invoice.id as string} onPress={() => toggle(f.invoice.id as string)} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48 }} accessibilityRole="checkbox" accessibilityState={{ checked: picked.has(f.invoice.id as string) }}>
                <Checkbox status={picked.has(f.invoice.id as string) ? 'checked' : 'unchecked'} />
                <View style={{ flex: 1 }}><Text style={{ fontWeight: '600' }}>{String(f.invoice.invoice_number)}</Text><Text style={{ color: colors.muted, ...typo.caption }}>{String(f.invoice.buyer_name)} · {dmy(f.invoice.invoice_date as string)}</Text></View>
                <Money paise={f.invoice.grand_total_paise as number} />
              </Pressable>
            ))}
          </View>
        ) : null}
        <Row><Checkbox status={cancelled ? 'checked' : 'unchecked'} onPress={() => setCancelled(!cancelled)} /><Text onPress={() => setCancelled(!cancelled)} style={{ flex: 1 }}>Include cancelled invoices (marked, excluded from totals)</Text></Row>
      </SectionCard>

      <SectionCard title="2 · Review">
        {loading && !list ? <Loading /> : (
          <>
            <KeyValue k="Invoices" v={String(sum.count)} bold />
            <KeyValue k="Taxable amount" v={formatINR(sum.taxablePaise)} />
            <KeyValue k="Total GST" v={formatINR(sum.gstPaise)} />
            <KeyValue k="Total invoice value" v={formatINR(sum.totalPaise)} bold />
            <KeyValue k="Paid" v={formatINR(sum.paidPaise)} />
            <KeyValue k="Outstanding" v={formatINR(sum.outstandingPaise)} />
            {(list ?? []).slice(0, 8).map((f) => (
              <Row key={f.invoice.id as string} style={{ justifyContent: 'space-between' }}>
                <Text numberOfLines={1} style={{ flex: 1 }}>{String(f.invoice.invoice_number)} · {String(f.invoice.buyer_name)}</Text>
                <StatusChip status={f.invoice.status === 'cancelled' ? 'cancelled' : f.paymentStatus} />
              </Row>
            ))}
            {(list?.length ?? 0) > 8 ? <Text style={{ color: colors.muted }}>…and {(list?.length ?? 0) - 8} more, in ascending invoice-number order.</Text> : null}
            {empty ? <Text style={{ color: colors.orange }}>No invoices match. Adjust the selection above.</Text> : null}
          </>
        )}
      </SectionCard>

      <SectionCard title="3 · Generate & share">
        <Text style={{ color: colors.muted, ...typo.caption }}>PDF: each invoice starts on a new page, ascending invoice number, copies kept together.</Text>
        <SegmentRow value={copies} onChange={setCopies} options={[{ value: 'original', label: 'Original' }, { value: 'duplicate', label: 'Duplicate' }, { value: 'both', label: 'Both copies' }]} />
        <ExportBar
          disabled={empty}
          resetKey={`${name}|${copies}|${(list ?? []).map((f) => f.invoice.id).join(',')}`}
          message={`Please find attached ${sum.count} invoice${sum.count === 1 ? '' : 's'} (total ₹${(sum.totalPaise / 100).toLocaleString('en-IN')}).`}
          makePdf={() => generateInvoicePdfs(env.db, { fulls: list ?? [], copies: copyKinds, companyId, baseName: name })}
          makeXlsx={() => generateInvoiceXlsx(env.db, list ?? [], name)}
        />
      </SectionCard>
      <Card style={{ marginTop: spacing.sm }}><Text style={{ color: colors.muted, ...typo.caption }}>Excel contains 5 sheets: Invoice Summary, Invoice Items, Customer Details, GST Summary, Payment Details.</Text></Card>
    </Screen>
  );
}
