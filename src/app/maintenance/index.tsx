import React, { useState } from 'react';
import { View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Text } from 'react-native-paper';
import { Card, Chip, EmptyState, Fab, Loading, Money, Row, Screen, SectionCard, SegmentRow } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { colors, spacing, typo } from '@/ui/theme';
import { dmy, todayIso, useDbQuery } from '@/ui/hooks';
import { presetRange, RANGE_OPTIONS, type RangeKey } from '@/ui/dateRange';
import { listMaintenance, maintenanceSummary } from '@/repos/costingQueries';
import { MAINTENANCE_CATEGORIES, maintenanceLabel } from '@/services/maintenanceService';
import { formatINR } from '@/domain/money';

export default function MaintenanceScreen() {
  const router = useRouter();
  const today = todayIso();
  const [key, setKey] = useState<RangeKey>('month');
  const [custom, setCustom] = useState({ from: presetRange('month', today).from, to: today });
  const [cat, setCat] = useState<string>('all');
  const r = key === 'custom' ? custom : presetRange(key, today);
  const { data } = useDbQuery(async (db) => ({ sum: await maintenanceSummary(db, r.from, r.to, today), jobs: await listMaintenance(db, r.from, r.to, cat === 'all' ? undefined : cat) }), [r.from, r.to, cat]);

  return (
    <>
    <Screen>
      <Stack.Screen options={{ title: 'Maintenance' }} />
      <SegmentRow horizontal value={key} onChange={setKey} options={RANGE_OPTIONS} />
      {key === 'custom' ? (
        <Row>
          <View style={{ flex: 1 }}><DateField label="From" value={custom.from} onChange={(v) => setCustom({ ...custom, from: v })} /></View>
          <View style={{ flex: 1 }}><DateField label="To" value={custom.to} onChange={(v) => setCustom({ ...custom, to: v })} /></View>
        </Row>
      ) : <Text style={{ color: colors.muted, ...typo.caption }}>{dmy(r.from)} to {dmy(r.to)}</Text>}
      {!data ? <Loading /> : (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {([['Spent', <Money key="a" paise={data.sum.totalPaise} bold size={18} />], ['Spares & parts', <Money key="b" paise={data.sum.partsPaise} bold size={18} />],
              ['Engineer / service', <Money key="c" paise={data.sum.servicePaise} bold size={18} />], ['Not paid yet', <Money key="d" paise={data.sum.unpaidPaise} bold size={18} color={data.sum.unpaidPaise ? colors.orange : colors.text} />]] as [string, React.ReactNode][]).map(([k, v]) => (
              <Card key={k} style={{ flexBasis: '48%', flexGrow: 1, padding: spacing.md, gap: 2 }}><Text style={{ color: colors.muted, ...typo.caption }}>{k}</Text>{v}</Card>
            ))}
          </View>

          {data.sum.dueSoon.length > 0 ? (
            <SectionCard title="Services due">
              {data.sum.dueSoon.map((d) => (
                <Row key={d.id} style={{ justifyContent: 'space-between' }}>
                  <Text style={{ flex: 1 }} numberOfLines={1}>{[d.asset, d.item].filter(Boolean).join(' · ')}</Text>
                  <Chip label={`${d.overdue ? 'Overdue ' : ''}${dmy(d.date)}`} tone={d.overdue ? 'red' : 'orange'} />
                </Row>
              ))}
            </SectionCard>
          ) : null}

          {data.sum.byAsset.length > 0 ? (
            <SectionCard title="Where the money went">
              {data.sum.byAsset.map((a) => (
                <Row key={a.asset} style={{ justifyContent: 'space-between' }}>
                  <Text style={{ flex: 1 }} numberOfLines={1}>{a.asset} <Text style={{ color: colors.muted, ...typo.caption }}>· {a.jobs} job{a.jobs === 1 ? '' : 's'}</Text></Text>
                  <Money paise={a.paise} bold />
                </Row>
              ))}
            </SectionCard>
          ) : null}

          <SegmentRow horizontal value={cat} onChange={setCat} options={[{ value: 'all', label: 'All' }, ...MAINTENANCE_CATEGORIES.map((c) => ({ value: c.value as string, label: c.label }))]} />
          {data.jobs.length === 0 ? <EmptyState title="No maintenance recorded" hint="Record each repair, spare part or engineer visit so you can see what the plant costs to keep running." action="Add job" onAction={() => router.push('/maintenance/form')} /> : data.jobs.map((j) => (
            <Card key={j.id} onPress={() => router.push(`/maintenance/form?id=${j.id}`)} style={{ padding: spacing.md, gap: 3 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ ...typo.body, fontWeight: '700', flex: 1 }} numberOfLines={1}>{j.item}</Text>
                <Money paise={j.amountPaise} bold />
              </Row>
              <Text style={{ color: colors.muted, ...typo.caption }} numberOfLines={2}>
                {[dmy(j.date), maintenanceLabel(j.category), j.asset, j.engineerName ?? j.vendor, j.partsPaise > 0 && j.servicePaise > 0 ? `parts ${formatINR(j.partsPaise)} + service ${formatINR(j.servicePaise)}` : null].filter(Boolean).join(' · ')}
              </Text>
              <Row><Chip label={j.paidOn ? `Paid ${dmy(j.paidOn)}` : 'Not paid'} tone={j.paidOn ? 'green' : 'orange'} /></Row>
            </Card>
          ))}
        </>
      )}
      <View style={{ height: 90 }} />
    </Screen>
    <Fab label="Add job" icon="plus" onPress={() => router.push('/maintenance/form')} />
    </>
  );
}
