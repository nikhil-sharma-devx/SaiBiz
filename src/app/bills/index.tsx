import React, { useState } from 'react';
import { View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Text } from 'react-native-paper';
import { Card, EmptyState, Fab, Loading, Money, Row, Screen, SegmentRow } from '@/ui/components';
import { TripStatusChip } from '@/ui/transportBits';
import { colors, spacing, typo } from '@/ui/theme';
import { dmy, todayIso, useDbQuery } from '@/ui/hooks';
import { presetRange } from '@/ui/dateRange';
import { billsSummary, listBills } from '@/repos/costingQueries';
import { BILL_TYPES } from '@/services/utilityService';
import { milliToDecimal } from '@/domain/money';

export default function BillsScreen() {
  const router = useRouter();
  const today = todayIso();
  const [type, setType] = useState<string>('electricity');
  const month = presetRange('month', today);
  const { data } = useDbQuery(async (db) => ({ sum: await billsSummary(db, today, month.from, month.to, type), bills: await listBills(db, today, type) }), [type]);
  const label = BILL_TYPES.find((t) => t.value === type)?.label ?? 'Bills';
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Electricity & bills' }} />
      <SegmentRow horizontal value={type} onChange={setType} options={BILL_TYPES.map((t) => ({ value: t.value, label: t.label }))} />
      {!data ? <Loading /> : (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {([
              [`${label} this month`, <Money key="a" paise={data.sum.costInRangePaise} bold size={18} />],
              ['Burning per day', <Money key="b" paise={data.sum.burnPerDayPaise} bold size={18} />],
              ['Still to pay', <Money key="c" paise={data.sum.outstandingPaise} bold size={18} color={data.sum.outstandingPaise ? colors.orange : colors.text} />],
              ['Last paid', <Text key="d" style={{ ...typo.bodyStrong }}>{data.sum.lastPaymentDate ? dmy(data.sum.lastPaymentDate) : 'Not yet'}</Text>],
            ] as [string, React.ReactNode][]).map(([k, v]) => (
              <Card key={k} style={{ flexBasis: '48%', flexGrow: 1, padding: spacing.md, gap: 2 }}><Text style={{ color: colors.muted, ...typo.caption }}>{k}</Text>{v}</Card>
            ))}
          </View>
          {data.sum.overduePaise > 0 ? <Card style={{ padding: spacing.md }}><Row style={{ justifyContent: 'space-between' }}><Text style={{ color: colors.red, fontWeight: '700' }}>Overdue</Text><Money paise={data.sum.overduePaise} bold color={colors.red} /></Row></Card> : null}
          {data.bills.length === 0 ? <EmptyState title={`No ${label.toLowerCase()} bills yet`} hint="Add each bill when it arrives: the amount, the billing period and the last date to pay. Brick costing uses it to share the cost over the days." action="Add bill" onAction={() => router.push(`/bills/form?type=${type}`)} /> : data.bills.map((b) => (
            <Card key={b.id} onPress={() => router.push(`/bills/${b.id}`)} style={{ padding: spacing.md, gap: 3 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ ...typo.body, fontWeight: '700', flex: 1 }} numberOfLines={1}>{b.periodFrom && b.periodTo ? `${dmy(b.periodFrom)} to ${dmy(b.periodTo)}` : `Bill ${dmy(b.billDate)}`}</Text>
                <TripStatusChip status={b.status} />
              </Row>
              <Text style={{ color: colors.muted, ...typo.caption }} numberOfLines={1}>{[`Received ${dmy(b.billDate)}`, b.dueDate && `Pay by ${dmy(b.dueDate)}`, b.lastPaidOn && `Paid on ${dmy(b.lastPaidOn)}`, b.unitsMilli > 0 && `${milliToDecimal(b.unitsMilli)} units`].filter(Boolean).join(' · ')}</Text>
              <Row style={{ justifyContent: 'space-between' }}>
                <Money paise={b.amountPaise} bold />
                {b.outstandingPaise > 0 ? <Text style={{ ...typo.caption, color: colors.orange }}>due <Money paise={b.outstandingPaise} color={colors.orange} /></Text> : null}
              </Row>
            </Card>
          ))}
        </>
      )}
      <View style={{ height: 90 }} />
      <Fab label="Add bill" icon="plus" onPress={() => router.push(`/bills/form?type=${type}`)} />
    </Screen>
  );
}
