import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native-paper';
import { Card, EmptyState, KeyValue, Loading, Money, Row, Screen, SectionCard, SegmentRow, Button } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { ExportBar } from '@/ui/ExportBar';
import { PickerModal } from '@/ui/PickerModal';
import { colors, typo } from '@/ui/theme';
import { dmy, todayIso, useDbQuery } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { customerLedger, listCustomers } from '@/repos/queries';
import { PRESET_LABELS, resolveRange, type RangePreset } from '@/export/dateRanges';
import { generateReportPdf, generateTableXlsx } from '@/export/actions';
import { formatIndianNumber, formatINR } from '@/domain/money';
import { isoToDate, paiseToRupees } from '@/export/excel';

const PRESETS: RangePreset[] = ['this_fy', 'this_month', 'last_month', 'last_3_months', 'last_fy', 'custom'];

export default function Ledger() {
  const env = useSession((s) => s.env)!;
  const companyId = useSession((s) => s.companyId)!;
  const params = useLocalSearchParams<{ customerId?: string }>();
  const [customerId, setCustomerId] = useState<string | undefined>(params.customerId);
  const [pick, setPick] = useState(false);
  const [preset, setPreset] = useState<RangePreset>('this_fy');
  const [custom, setCustom] = useState({ from: todayIso(), to: todayIso() });
  const range = useMemo(() => { try { return resolveRange(preset, todayIso(), preset === 'custom' ? custom : undefined); } catch { return null; } }, [preset, custom]);

  const { data: customers } = useDbQuery((db) => listCustomers(db, '', true), []);
  const { data: led } = useDbQuery(async (db) => (customerId && range ? customerLedger(db, customerId, range.from, range.to) : null), [customerId, JSON.stringify(range)]);
  const cust = customers?.find((c) => c.id === customerId);

  const table = () => ({
    title: `Statement of account – ${cust?.name as string}`, subtitle: `${dmy(range!.from)} to ${dmy(range!.to)}`,
    columns: [{ label: 'Date' }, { label: 'Description' }, { label: 'Debit', align: 'right' as const }, { label: 'Credit', align: 'right' as const }, { label: 'Balance', align: 'right' as const }],
    rows: led!.entries.map((e) => [dmy(e.date), e.description, e.debit ? formatIndianNumber(e.debit) : '–', e.credit ? formatIndianNumber(e.credit) : '–', formatIndianNumber(e.balance)]),
    totalsRow: ['', 'Closing balance', '', '', formatIndianNumber(led!.closing)],
    notes: ['Debit = invoices raised; Credit = payments received. Calculated from recorded invoices and payments.'],
  });
  const name = `Statement_${String(cust?.name ?? 'customer')}_${range?.from}_${range?.to}`;

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Customer ledger' }} />
      <Card style={{ marginBottom: 12 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ fontWeight: '700', flex: 1 }}>{cust ? (cust.name as string) : 'No customer selected'}</Text>
          <Button mode="outlined" onPress={() => setPick(true)}>{cust ? 'Change' : 'Select customer'}</Button>
        </Row>
      </Card>
      <SectionCard title="Period">
        <SegmentRow value={preset} onChange={setPreset} options={PRESETS.map((p) => ({ value: p, label: PRESET_LABELS[p] }))} />
        {preset === 'custom' ? <Row><View style={{ flex: 1 }}><DateField label="From" value={custom.from} onChange={(v) => setCustom({ ...custom, from: v })} /></View><View style={{ flex: 1 }}><DateField label="To" value={custom.to} onChange={(v) => setCustom({ ...custom, to: v })} /></View></Row> : null}
      </SectionCard>

      {!customerId ? <EmptyState title="Choose a customer" hint="The statement is built from their real invoices and payments." /> : !range ? <EmptyState title="Check the dates" hint="From must be on or before To." /> : !led ? <Loading /> : (
        <>
          <SectionCard title="Statement">
            {led.entries.length === 0 ? <Text style={{ color: colors.muted }}>No transactions in this period.</Text> : led.entries.map((e, n) => (
              <View key={n} style={{ borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 6 }}>
                <Row style={{ justifyContent: 'space-between' }}><Text style={{ color: colors.muted, ...typo.caption }}>{dmy(e.date)}</Text><Money paise={e.balance} bold /></Row>
                <Text numberOfLines={2}>{e.description}</Text>
                <Row>{e.debit ? <Text style={{ color: colors.text }}>Debit {formatINR(e.debit)}</Text> : null}{e.credit ? <Text style={{ color: colors.green }}>Credit {formatINR(e.credit)}</Text> : null}</Row>
              </View>
            ))}
            <KeyValue k="Closing balance" v={<Money paise={led.closing} bold color={led.closing > 0 ? colors.orange : colors.green} />} />
          </SectionCard>
          <SectionCard title="Export statement">
            <ExportBar
              disabled={led.entries.length === 0}
              message={`Statement of account for ${cust?.name as string}. Closing balance ₹${formatIndianNumber(led.closing, false)}.`}
              makePdf={async () => [await generateReportPdf(env.db, companyId, table(), name)]}
              makeXlsx={() => generateTableXlsx([{
                name: 'Statement', headers: ['Date', 'Description', 'Debit', 'Credit', 'Balance'],
                rows: [...led.entries.map((e) => [isoToDate(e.date), e.description, paiseToRupees(e.debit), paiseToRupees(e.credit), paiseToRupees(e.balance)] as (string | number | Date)[])],
                formats: { 0: 'date', 2: 'money', 3: 'money', 4: 'money' },
              }], name)}
            />
          </SectionCard>
        </>
      )}
      <PickerModal visible={pick} onDismiss={() => setPick(false)} title="Select customer" onSelect={(k) => { setCustomerId(k); setPick(false); }}
        items={(customers ?? []).map((c) => ({ key: c.id as string, title: c.name as string, subtitle: c.outstanding_paise > 0 ? `Outstanding ${formatINR(c.outstanding_paise)}` : undefined }))} />
    </Screen>
  );
}

