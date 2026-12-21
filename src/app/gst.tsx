import React, { useMemo, useState } from 'react';
import { Stack } from 'expo-router';
import { Text } from 'react-native-paper';
import { Card, KeyValue, Money, Screen, SectionCard, SegmentRow } from '@/ui/components';
import { ExportBar } from '@/ui/ExportBar';
import { InfoTip } from '@/ui/InfoTip';
import { colors, spacing, typo } from '@/ui/theme';
import { dmy, todayIso, useDbQuery } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { gstPosition } from '@/repos/purchaseQueries';
import { PRESET_LABELS, resolveRange, type RangePreset } from '@/export/dateRanges';
import { generateReportPdf, generateTableXlsx } from '@/export/actions';
import { GST_DISCLAIMER, gstSummaryTable } from '@/export/purchaseReports';
import { formatINR } from '@/domain/money';
import { paiseToRupees } from '@/export/excel';

const PRESETS: RangePreset[] = ['this_month', 'last_month', 'this_fy', 'last_fy'];

export default function Gst() {
  const env = useSession((s) => s.env)!;
  const companyId = useSession((s) => s.companyId)!;
  const [preset, setPreset] = useState<RangePreset>('this_month');
  const range = useMemo(() => resolveRange(preset, todayIso()), [preset]);
  const { data: g } = useDbQuery((db) => gstPosition(db, range), [preset]);
  const name = `GST_summary_${range.from}_${range.to}`;
  const heads = (label: string, h: { cgstPaise: number; sgstPaise: number; igstPaise: number; totalPaise: number }, color?: string) => (
    <SectionCard title={label}>
      <KeyValue k="CGST" v={formatINR(h.cgstPaise)} /><KeyValue k="SGST" v={formatINR(h.sgstPaise)} /><KeyValue k="IGST" v={formatINR(h.igstPaise)} />
      <KeyValue k="Total" v={<Money paise={h.totalPaise} bold color={color} />} bold />
    </SectionCard>
  );

  return (
    <Screen>
      <Stack.Screen options={{ title: 'GST summary' }} />
      <Card style={{ backgroundColor: colors.orangeBg, marginBottom: spacing.md }}>
        <Text style={{ fontWeight: '700', color: colors.orange }}>Indicative GST Summary – Verify before filing</Text>
        <Text style={{ ...typo.caption, color: colors.muted }}>{GST_DISCLAIMER}</Text>
      </Card>
      <SegmentRow value={preset} onChange={setPreset} options={PRESETS.map((p) => ({ value: p, label: PRESET_LABELS[p] }))} />
      <Text style={{ color: colors.muted, marginVertical: spacing.sm }}>{dmy(range.from)} to {dmy(range.to)}</Text>
      {g ? (
        <>
          <Card style={{ marginBottom: spacing.md }}>
            <Text style={{ color: colors.muted }}>{g.netPositionPaise >= 0 ? 'Indicative GST payable' : 'Indicative excess input credit'}</Text>
            <Money paise={Math.abs(g.netPositionPaise)} bold size={26} color={g.netPositionPaise >= 0 ? colors.red : colors.green} />
            <Text style={{ ...typo.caption, color: colors.muted, marginTop: 4 }}>Output tax {formatINR(g.output.totalPaise)} minus eligible ITC {formatINR(g.eligibleItcNetPaise)}. Only ITC marked Eligible is counted.</Text>
          </Card>
          {heads(`Output tax on sales (${g.output.invoiceCount} invoices)`, g.output)}
          {heads('Input tax – Eligible ITC', g.input.eligible, colors.green)}
          {heads('Input tax – Ineligible', g.input.ineligible)}
          {heads('Input tax – Pending verification', g.input.pending, colors.orange)}
          <SectionCard title="ITC reversal on returns" right={<InfoTip topic="itc" />}>
            <KeyValue k="Credit notes (tax)" v={formatINR(g.returns.taxPaise)} />
            <KeyValue k="Eligible ITC to reverse" v={formatINR(g.returns.itcReversalPaise)} />
          </SectionCard>
          <Text style={{ ...typo.caption, color: colors.muted, marginBottom: spacing.md }}>
            Expenses are not counted as input tax. Pending items stay out of the net figure until you classify them. Recording purchase GST does not automatically make it claimable. Verify with your accountant.
          </Text>
          <SectionCard title="Export">
            <ExportBar message={`Indicative GST summary ${dmy(range.from)} to ${dmy(range.to)} (verify before filing)`}
              makePdf={async () => [await generateReportPdf(env.db, companyId, gstSummaryTable(g), name)]}
              makeXlsx={() => generateTableXlsx([{
                name: 'GST summary', headers: ['Item', 'CGST', 'SGST', 'IGST', 'Total'],
                rows: [
                  ['Output tax (sales)', g.output], ['Input tax - eligible', g.input.eligible], ['Input tax - ineligible', g.input.ineligible], ['Input tax - pending verification', g.input.pending],
                ].map(([k, h]) => { const x = h as typeof g.output; return [k as string, paiseToRupees(x.cgstPaise), paiseToRupees(x.sgstPaise), paiseToRupees(x.igstPaise), paiseToRupees(x.totalPaise)]; }).concat([['ITC reversed on returns', 0, 0, 0, paiseToRupees(g.returns.itcReversalPaise)], ['Indicative net position (positive = payable)', 0, 0, 0, paiseToRupees(g.netPositionPaise)], [GST_DISCLAIMER, 0, 0, 0, 0]]),
                formats: { 1: 'money', 2: 'money', 3: 'money', 4: 'money' },
              }], name)} />
          </SectionCard>
        </>
      ) : null}
    </Screen>
  );
}
