import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Stack } from 'expo-router';
import { Searchbar, Text } from 'react-native-paper';
import { Loading, Row, Screen, SectionCard, SegmentRow } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { ExportBar } from '@/ui/ExportBar';
import { ReportTableView } from '@/ui/ReportTableView';
import { colors } from '@/ui/theme';
import { todayIso, useDbQuery } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { PRESET_LABELS, resolveRange, type RangePreset } from '@/export/dateRanges';
import { generateReportPdf, generateTableXlsx } from '@/export/actions';
import { getOpsSettings } from '@/services/opsSettings';
import { listGroups } from '@/repos/labourQueries';
import { listProducts } from '@/repos/queries';
import { OPS_REPORTS, buildOpsReport, type OpsSection } from '@/repos/opsReports';
import { toReportTable, toSheet, type ReportData } from '@/repos/reportDefs';

const PRESETS: RangePreset[] = ['today', 'this_week', 'this_month', 'last_month', 'this_fy', 'custom'];
const SECTIONS: OpsSection[] = ['Labour', 'Production', 'Inventory'];

export default function OpsReports() {
  const env = useSession((s) => s.env)!;
  const companyId = useSession((s) => s.companyId)!;
  const [section, setSection] = useState<OpsSection>('Labour');
  const [key, setKey] = useState(OPS_REPORTS[0]!.key);
  const [preset, setPreset] = useState<RangePreset>('this_month');
  const [custom, setCustom] = useState({ from: todayIso(), to: todayIso() });
  const [groupId, setGroupId] = useState('');
  const [productId, setProductId] = useState('');
  const [ledgerType, setLedgerType] = useState<'all' | 'production' | 'payment'>('all');
  const [search, setSearch] = useState('');

  const defs = OPS_REPORTS.filter((r) => r.section === section);
  const def = OPS_REPORTS.find((r) => r.key === key)!;
  const range = useMemo(() => { try { return resolveRange(preset, todayIso(), preset === 'custom' ? custom : undefined); } catch { return null; } }, [preset, custom]);
  const { data: refs } = useDbQuery(async (db) => ({ groups: await listGroups(db, true), products: (await listProducts(db, '', false)).filter((p) => p.track_inventory), ops: await getOpsSettings(db) }), []);
  const gid = groupId || (def.needs === 'group' ? refs?.groups[0]?.id ?? '' : '');
  const pid = productId || (def.needs === 'product' ? (refs?.products[0]?.id as string | undefined) ?? '' : '');
  const { data, loading } = useDbQuery<ReportData | null>(async (db) => (range && refs ? buildOpsReport(db, key, range, todayIso(), { groupId: gid || undefined, productId: pid || undefined, ledgerType, lowStockMilli: refs.ops.lowStockMilli }) : null), [key, JSON.stringify(range), gid, pid, ledgerType, !!refs]);

  const shown = useMemo(() => {
    if (!data) return null;
    const t = search.trim().toLowerCase();
    return t ? { ...data, rows: data.rows.filter((r) => r.some((c) => typeof c === 'string' && c.toLowerCase().includes(t))), totals: undefined } : data;
  }, [data, search]);
  const name = `${key}_${range?.from}_${range?.to}`;

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Labour & stock reports' }} />
      <SectionCard title="Report">
        <SegmentRow value={section} onChange={(s) => { setSection(s); setKey(OPS_REPORTS.find((r) => r.section === s)!.key); }} options={SECTIONS.map((s) => ({ value: s, label: s }))} />
        <SegmentRow horizontal value={key} onChange={setKey} options={defs.map((r) => ({ value: r.key, label: r.label }))} />
      </SectionCard>
      <SectionCard title="Filters">
        <SegmentRow horizontal value={preset} onChange={setPreset} options={PRESETS.map((p) => ({ value: p, label: PRESET_LABELS[p] }))} />
        {preset === 'custom' ? <Row><View style={{ flex: 1 }}><DateField label="From" value={custom.from} onChange={(v) => setCustom({ ...custom, from: v })} /></View><View style={{ flex: 1 }}><DateField label="To" value={custom.to} onChange={(v) => setCustom({ ...custom, to: v })} /></View></Row> : null}
        {!range ? <Text style={{ color: colors.red }}>&ldquo;From&rdquo; must be on or before &ldquo;To&rdquo;.</Text> : null}
        {section !== 'Inventory' && (refs?.groups.length ?? 0) > 1 ? <SegmentRow horizontal value={gid} onChange={setGroupId} options={[...(def.needs === 'group' ? [] : [{ value: '', label: 'All groups' }]), ...(refs?.groups ?? []).map((g) => ({ value: g.id, label: g.name }))]} /> : null}
        {section === 'Inventory' && key !== 'inv_current' && key !== 'inv_low' && key !== 'inv_closing' && (refs?.products.length ?? 0) > 0 ? <SegmentRow horizontal value={pid} onChange={setProductId} options={[...(def.needs === 'product' ? [] : [{ value: '', label: 'All products' }]), ...(refs?.products ?? []).map((p) => ({ value: p.id as string, label: p.name as string }))]} /> : null}
        {key === 'ledger' ? <SegmentRow value={ledgerType} onChange={setLedgerType} options={[{ value: 'all', label: 'All' }, { value: 'production', label: 'Production' }, { value: 'payment', label: 'Payments' }]} /> : null}
        <Searchbar placeholder="Search in this report" value={search} onChangeText={setSearch} style={{ backgroundColor: colors.card }} inputStyle={{ minHeight: 0 }} />
      </SectionCard>

      {loading && !shown ? <Loading /> : shown ? <ReportTableView data={shown} /> : null}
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
