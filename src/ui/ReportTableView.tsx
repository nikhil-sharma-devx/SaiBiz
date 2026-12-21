import React from 'react';
import { ScrollView, View } from 'react-native';
import { Text } from 'react-native-paper';
import { Card, EmptyState, Row } from './components';
import { colors } from './theme';
import { bpToPercent, formatIndianNumber, milliToDecimal } from '@/domain/money';
import type { ReportData } from '@/repos/reportDefs';

const cell = (kind: string, v: string | number) =>
  typeof v === 'string' ? v : kind === 'money' ? formatIndianNumber(v, false) : kind === 'qty' ? milliToDecimal(v) || '0' : kind === 'pct' ? `${bpToPercent(v)}%` : String(v);

/** Scrollable table for any ReportData (wide reports scroll sideways instead of squeezing). */
export function ReportTableView({ data, empty = 'No data for this period' }: { data: ReportData; empty?: string }) {
  const w = Math.max(data.columns.length * 92, 300);
  return (
    <Card style={{ marginBottom: 12 }}>
      <Text variant="titleMedium" style={{ color: colors.navy }}>{data.title}</Text>
      <Text style={{ color: colors.muted, marginBottom: 8, fontSize: 12 }}>{data.subtitle}</Text>
      {data.rows.length === 0 ? <EmptyState title={empty} /> : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={{ width: w }}>
            <Row style={{ borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 4 }}>
              {data.columns.map((c, i) => <Text key={i} style={{ flex: 1, fontWeight: '700', fontSize: 11, textAlign: c.kind === 'text' ? 'left' : 'right' }}>{c.label}</Text>)}
            </Row>
            {data.rows.map((r, n) => (
              <Row key={n} style={{ paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                {r.map((v, i) => <Text key={i} style={{ flex: 1, fontSize: 12, textAlign: data.columns[i]!.kind === 'text' ? 'left' : 'right' }}>{cell(data.columns[i]!.kind, v)}</Text>)}
              </Row>
            ))}
            {data.totals ? <Row style={{ paddingTop: 6 }}>{data.totals.map((v, i) => <Text key={i} style={{ flex: 1, fontSize: 12, fontWeight: '700', textAlign: data.columns[i]!.kind === 'text' ? 'left' : 'right' }}>{cell(data.columns[i]!.kind, v)}</Text>)}</Row> : null}
          </View>
        </ScrollView>
      )}
    </Card>
  );
}
