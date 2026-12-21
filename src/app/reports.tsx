import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Stack } from 'expo-router';
import { Text } from 'react-native-paper';
import { Card, EmptyState, Loading, Row, Screen, SectionCard, SegmentRow } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { ExportBar } from '@/ui/ExportBar';
import { colors, typo } from '@/ui/theme';
import { todayIso, useDbQuery } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { PRESET_LABELS, resolveRange, type RangePreset } from '@/export/dateRanges';
import { REPORTS, buildReport, toReportTable, toSheet, type ReportKey } from '@/repos/reportDefs';
import { generateReportPdf, generateTableXlsx } from '@/export/actions';
import { formatIndianNumber, milliToDecimal, bpToPercent } from '@/domain/money';

const PRESETS: RangePreset[] = ['this_month', 'last_month', 'last_3_months', 'this_fy', 'last_fy', 'today', 'this_week', 'custom'];

export default function Reports() {
  const env = useSession((s) => s.env)!;
  const companyId = useSession((s) => s.companyId)!;
  const [key, setKey] = useState<ReportKey>('sales_month');
  const [preset, setPreset] = useState<RangePreset>('this_fy');
  const [custom, setCustom] = useState({ from: todayIso(), to: todayIso() });
  const range = useMemo(() => { try { return resolveRange(preset, todayIso(), preset === 'custom' ? custom : undefined); } catch { return null; } }, [preset, custom]);
  const { data, loading } = useDbQuery(async (db) => (range ? buildReport(db, key, range, todayIso()) : null), [key, JSON.stringify(range)]);
  const name = `${key}_${range?.from}_${range?.to}`;

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Reports' }} />
      <SectionCard title="Report">
        <SegmentRow value={key} onChange={setKey} options={REPORTS.map((r) => ({ value: r.key, label: r.label }))} />
      </SectionCard>
      <SectionCard title="Period">
        <SegmentRow value={preset} onChange={setPreset} options={PRESETS.map((p) => ({ value: p, label: PRESET_LABELS[p] }))} />
        {preset === 'custom' ? <Row><View style={{ flex: 1 }}><DateField label="From" value={custom.from} onChange={(v) => setCustom({ ...custom, from: v })} /></View><View style={{ flex: 1 }}><DateField label="To" value={custom.to} onChange={(v) => setCustom({ ...custom, to: v })} /></View></Row> : null}
        {!range ? <Text style={{ color: colors.red }}>&ldquo;From&rdquo; must be on or before &ldquo;To&rdquo;.</Text> : null}
      </SectionCard>

      {loading && !data ? <Loading /> : data ? (
        <Card style={{ marginBottom: 12 }}>
          <Text variant="titleMedium" style={{ color: colors.navy }}>{data.title}</Text>
          <Text style={{ color: colors.muted, marginBottom: 8, ...typo.caption }}>{data.subtitle}</Text>
          {data.rows.length === 0 ? <EmptyState title="No data for this period" hint="Reports are built from your real invoices, payments and expenses." /> : (
            <>
              <Row style={{ borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 4 }}>
                {data.columns.map((c, i) => <Text key={i} style={{ flex: i === 0 ? 1.6 : 1, ...typo.caption, fontWeight: '700', textAlign: c.kind === 'text' ? 'left' : 'right' }}>{c.label}</Text>)}
              </Row>
              {data.rows.map((r, n) => (
                <Row key={n} style={{ paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                  {r.map((v, i) => <Text key={i} style={{ flex: i === 0 ? 1.6 : 1, ...typo.caption, textAlign: data.columns[i]!.kind === 'text' ? 'left' : 'right' }}>{cell(data.columns[i]!.kind, v)}</Text>)}
                </Row>
              ))}
              {data.totals ? <Row style={{ paddingTop: 6 }}>{data.totals.map((v, i) => <Text key={i} style={{ flex: i === 0 ? 1.6 : 1, ...typo.caption, fontWeight: '700', textAlign: data.columns[i]!.kind === 'text' ? 'left' : 'right' }}>{cell(data.columns[i]!.kind, v)}</Text>)}</Row> : null}
            </>
          )}
        </Card>
      ) : null}

      {data && data.rows.length > 0 ? (
        <SectionCard title="Export this report">
          <ExportBar message={`${data.title} (${data.subtitle})`}
            makePdf={async () => [await generateReportPdf(env.db, companyId, toReportTable(data), name)]}
            makeXlsx={() => generateTableXlsx([toSheet(data)], name)} />
        </SectionCard>
      ) : null}
    </Screen>
  );
}

const cell = (kind: string, v: string | number) =>
  typeof v === 'string' ? v : kind === 'money' ? formatIndianNumber(v, false) : kind === 'qty' ? milliToDecimal(v) || '0' : kind === 'pct' ? `${bpToPercent(v)}%` : String(v);
