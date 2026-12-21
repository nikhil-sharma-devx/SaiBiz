import React, { useState } from 'react';
import { View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Text } from 'react-native-paper';
import { Card, Chip, EmptyState, Fab, Loading, Money, Row, Screen, SectionCard, SegmentRow, Button } from '@/ui/components';
import { TripStatusChip } from '@/ui/transportBits';
import { colors, spacing, typo } from '@/ui/theme';
import { dmy, todayIso, useDbQuery } from '@/ui/hooks';
import { listTrips, listVehicles, transportSummary } from '@/repos/transportQueries';
import { DIRECTION_LABEL, vehicleTypeLabel } from '@/domain/transport';
import { milliToDecimal } from '@/domain/money';

type Filter = 'all' | 'unpaid' | 'paid';

export default function TransportHub() {
  const router = useRouter();
  const today = todayIso();
  const [filter, setFilter] = useState<Filter>('all');
  const { data } = useDbQuery(async (db) => ({
    sum: await transportSummary(db, today), vehicles: await listVehicles(db), trips: await listTrips(db, today, { status: filter }),
  }), [filter]);
  if (!data) return <Screen><Loading /></Screen>;
  const { sum, vehicles, trips } = data;
  return (
    <>
    <Screen>
      <Stack.Screen options={{ title: 'Transport' }} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {([['Trips', <Text key="a" style={{ ...typo.headline }}>{sum.tripCount}</Text>], ['Transport cost', <Money key="b" paise={sum.freightPaise} bold size={18} />],
          ['Paid', <Money key="c" paise={sum.paidPaise} bold size={18} />], ['To pay', <Money key="d" paise={sum.outstandingPaise} bold size={18} color={sum.outstandingPaise ? colors.orange : colors.text} />]] as [string, React.ReactNode][]).map(([k, v]) => (
          <Card key={k} style={{ flexBasis: '48%', flexGrow: 1, padding: spacing.md, gap: 2 }}><Text style={{ color: colors.muted, ...typo.caption }}>{k}</Text>{v}</Card>
        ))}
      </View>
      {sum.overduePaise > 0 ? <Card style={{ padding: spacing.md }}><Row style={{ justifyContent: 'space-between' }}><Text style={{ color: colors.red, fontWeight: '700' }}>Overdue</Text><Money paise={sum.overduePaise} bold color={colors.red} /></Row></Card> : null}

      {sum.byTransporter.some((b) => b.outstandingPaise > 0) ? (
        <SectionCard title="To pay, by transporter">
          {sum.byTransporter.filter((b) => b.outstandingPaise > 0).map((b) => (
            <Row key={b.name} style={{ justifyContent: 'space-between' }}>
              <Text style={{ flex: 1 }}>{b.name} <Text style={{ color: colors.muted, ...typo.caption }}>· {b.trips} trip{b.trips === 1 ? '' : 's'}</Text></Text>
              <Money paise={b.outstandingPaise} bold color={colors.orange} />
            </Row>
          ))}
        </SectionCard>
      ) : null}

      <SectionCard title="Vehicles" right={<Button compact onPress={() => router.push('/transport/vehicle-form')}>+ Vehicle</Button>}>
        {vehicles.length === 0 ? <EmptyState title="No vehicles yet" hint="Add your own trucks and tractors, or a hired transporter's vehicle, with its capacity." action="Add vehicle" onAction={() => router.push('/transport/vehicle-form')} /> : vehicles.map((v) => (
          <Card key={v.id} onPress={() => router.push(`/transport/vehicle-form?id=${v.id}`)} style={{ padding: spacing.md, gap: 2, opacity: v.isActive ? 1 : 0.6 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text numberOfLines={1} style={{ ...typo.body, fontWeight: '700', flex: 1 }}>{vehicleTypeLabel(v.vehicleType)}{v.registrationNo ? ` · ${v.registrationNo}` : ''}</Text>
              <Chip label={v.ownerType === 'own' ? 'Own' : 'Hired'} tone={v.ownerType === 'own' ? 'green' : 'blue'} />
            </Row>
            <Text style={{ color: colors.muted, ...typo.caption }} numberOfLines={1}>{[v.capacityText && `Capacity ${v.capacityText}`, v.transporterName, `${v.trips} trip${v.trips === 1 ? '' : 's'}`, v.isActive ? null : 'Inactive'].filter(Boolean).join(' · ')}</Text>
          </Card>
        ))}
      </SectionCard>

      <SectionCard title="Trips">
        <SegmentRow value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'unpaid', label: 'To pay' }, { value: 'paid', label: 'Paid' }]} />
        {trips.length === 0 ? <EmptyState title={filter === 'all' ? 'No trips yet' : 'Nothing here'} hint="Record each delivery or incoming load with its transport cost." action={filter === 'all' ? 'Add trip' : undefined} onAction={() => router.push('/transport/trip-form')} /> : trips.map((t) => (
          <Card key={t.id} onPress={() => router.push(`/transport/trip/${t.id}`)} style={{ padding: spacing.md, gap: 3 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text numberOfLines={1} style={{ ...typo.body, fontWeight: '700', flex: 1 }}>{t.partyName ?? DIRECTION_LABEL[t.direction]}</Text>
              <TripStatusChip status={t.status} />
            </Row>
            <Text numberOfLines={1} style={{ color: colors.muted, ...typo.caption }}>{[dmy(t.date), t.direction === 'outward' ? 'Delivery' : 'Incoming', t.vehicleLabel, t.productName && `${t.productName}${t.quantityMilli ? ` ${milliToDecimal(t.quantityMilli)} ${t.unit ?? ''}` : ''}`].filter(Boolean).join(' · ')}</Text>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ color: colors.muted, ...typo.caption }}>{t.freightPaise ? `Cost` : 'No cost'}</Text>
              {t.freightPaise ? <Text style={{ ...typo.caption }}><Money paise={t.freightPaise} bold />{t.outstandingPaise > 0 ? <Text style={{ color: colors.orange }}>  ·  due </Text> : null}{t.outstandingPaise > 0 ? <Money paise={t.outstandingPaise} color={colors.orange} /> : null}</Text> : null}
            </Row>
          </Card>
        ))}
      </SectionCard>
      <View style={{ height: 90 }} />
    </Screen>
    <Fab label="Add trip" icon="truck-plus-outline" onPress={() => router.push('/transport/trip-form')} />
    </>
  );
}
