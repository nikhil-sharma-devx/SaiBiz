import React, { useState } from 'react';
import { View } from 'react-native';
import { Stack } from 'expo-router';
import { Text } from 'react-native-paper';
import { Button, Card, EmptyState, KeyValue, Loading, Row, Screen, SectionCard } from '@/ui/components';
import { ExportBar } from '@/ui/ExportBar';
import { colors, spacing, typo } from '@/ui/theme';
import { todayIso, useDbQuery } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { gstr1For } from '@/repos/gstr1Queries';
import { writeJson, writeXlsx, type GeneratedFile } from '@/platform/files';
import { buildTableWorkbook, workbookToBase64 } from '@/export/excel';
import { formatINR } from '@/domain/money';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function previousMonth(today: string) {
  const y = Number(today.slice(0, 4)); const m = Number(today.slice(5, 7));
  return m === 1 ? { year: y - 1, month: 12 } : { year: y, month: m - 1 };
}

export default function Gstr1() {
  const env = useSession((s) => s.env)!;
  const companyId = useSession((s) => s.companyId)!;
  const [period, setPeriod] = useState(() => previousMonth(todayIso()));
  const { data: r, loading } = useDbQuery((db) => gstr1For(db, companyId, period.year, period.month), [period.year, period.month]);
  const step = (d: number) => setPeriod((p) => { const n = p.year * 12 + (p.month - 1) + d; return { year: Math.floor(n / 12), month: (n % 12) + 1 }; });
  const label = `${MONTHS[period.month - 1]} ${period.year}`;
  const errors = r?.issues.filter((i) => i.severity === 'error') ?? [];
  const warnings = r?.issues.filter((i) => i.severity === 'warning') ?? [];
  const file = `GSTR1_${period.year}-${String(period.month).padStart(2, '0')}`;

  const makeJson = async (): Promise<GeneratedFile> => writeJson(JSON.stringify((await gstr1For(env.db, companyId, period.year, period.month)).json, null, 2), file);
  const makeXlsx = async (): Promise<GeneratedFile> => {
    const x = (await gstr1For(env.db, companyId, period.year, period.month)).rows;
    const wb = buildTableWorkbook([
      { name: 'b2b', headers: ['GSTIN', 'Buyer', 'Invoice no', 'Date', 'Invoice value', 'Place of supply', 'Reverse charge', 'Type', 'Rate %', 'Taxable', 'IGST', 'CGST', 'SGST', 'Cess'], rows: x.b2b, formats: { 4: 'money', 9: 'money', 10: 'money', 11: 'money', 12: 'money' } },
      { name: 'b2cl', headers: ['Place of supply', 'Invoice no', 'Date', 'Invoice value', 'Rate %', 'Taxable', 'IGST', 'Cess'], rows: x.b2cl },
      { name: 'b2cs', headers: ['Supply type', 'Place of supply', 'Rate %', 'Taxable', 'IGST', 'CGST', 'SGST', 'Cess'], rows: x.b2cs },
      { name: 'nil', headers: ['Description', 'Nil rated', 'Exempted', 'Non-GST'], rows: x.nil },
      { name: 'hsn', headers: ['Buyer type', 'HSN', 'Description', 'UQC', 'Quantity', 'Rate %', 'Taxable', 'IGST', 'CGST', 'SGST', 'Cess'], rows: x.hsn },
      { name: 'docs', headers: ['Document', 'Range', 'From', 'To', 'Total', 'Cancelled', 'Net issued'], rows: x.docs },
    ]);
    return writeXlsx(workbookToBase64(wb), file);
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: 'GSTR-1 export' }} />
      <Card style={{ backgroundColor: colors.orangeBg, marginBottom: spacing.md }}>
        <Text style={{ fontWeight: '700', color: colors.orange }}>Draft for your accountant</Text>
        <Text style={{ ...typo.caption, color: colors.muted }}>
          The JSON follows the layout of the GST offline tool, but GSTN has not published an official schema. Open it in the offline tool or the portal&apos;s upload check before filing. Exports, SEZ, credit notes and advances are not included.
        </Text>
      </Card>
      <Row style={{ alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md }}>
        <Button compact mode="outlined" icon="chevron-left" onPress={() => step(-1)}>Prev</Button>
        <Text style={{ ...typo.title }}>{label}</Text>
        <Button compact mode="outlined" icon="chevron-right" contentStyle={{ flexDirection: 'row-reverse' }} onPress={() => step(1)}>Next</Button>
      </Row>
      {loading || !r ? <Loading /> : r.counts.issued + r.counts.cancelled === 0 ? (
        <EmptyState title={`No invoices in ${label}`} hint="Pick another month." />
      ) : (
        <>
          {errors.length > 0 ? (
            <Card style={{ backgroundColor: colors.redBg, marginBottom: spacing.md }}>
              <Text style={{ fontWeight: '700', color: colors.red }}>Fix before filing ({errors.length})</Text>
              {errors.map((e, k) => <Text key={k} style={{ ...typo.caption, marginTop: 4 }}>{e.invoice ? `${e.invoice}: ` : ''}{e.message}</Text>)}
            </Card>
          ) : (
            <Card style={{ backgroundColor: colors.greenBg, marginBottom: spacing.md }}>
              <Text style={{ fontWeight: '700', color: colors.green }}>No blocking problems found</Text>
            </Card>
          )}
          {warnings.length > 0 ? (
            <SectionCard title={`Please check (${warnings.length})`}>
              {warnings.map((w, k) => <Text key={k} style={{ ...typo.caption, color: colors.muted, marginBottom: 4 }}>{w.invoice ? `${w.invoice}: ` : ''}{w.message}</Text>)}
            </SectionCard>
          ) : null}
          <SectionCard title="What is in the file">
            <KeyValue k="B2B invoices (registered buyers)" v={String(r.counts.b2b)} />
            <KeyValue k="B2C large invoices (inter-state)" v={String(r.counts.b2cl)} />
            <KeyValue k="B2C small (grouped lines)" v={String(r.counts.b2cs)} />
            <KeyValue k="HSN summary lines" v={String(r.counts.hsn)} />
            <KeyValue k="Invoices issued / cancelled" v={`${r.counts.issued} / ${r.counts.cancelled}`} />
          </SectionCard>
          <SectionCard title="Tax in this file">
            <KeyValue k="Taxable value" v={formatINR(r.totals.taxablePaise)} />
            <KeyValue k="CGST" v={formatINR(r.totals.cgstPaise)} />
            <KeyValue k="SGST" v={formatINR(r.totals.sgstPaise)} />
            <KeyValue k="IGST" v={formatINR(r.totals.igstPaise)} />
          </SectionCard>
          <View style={{ height: spacing.sm }} />
          <SectionCard title="Export">
            <ExportBar message={`GSTR-1 data for ${label} (draft, verify before filing)`} makeXlsx={makeXlsx} makeJson={makeJson} />
          </SectionCard>
        </>
      )}
    </Screen>
  );
}
