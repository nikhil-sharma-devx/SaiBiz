import React, { useState } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Dialog, Portal, Text, TextInput } from 'react-native-paper';
import { Card, KeyValue, Loading, Money, Row, Screen, SectionCard, SegmentRow, Button, EmptyState } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { TripStatusChip } from '@/ui/transportBits';
import { colors, spacing, typo } from '@/ui/theme';
import { dmy, todayIso, useAction, useDbQuery, useUndoable, confirm } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { deleteTrip, recordTripPayment, restoreTrip, restoreTripPayment, voidTripPayment } from '@/services/transportService';
import { getTripDetail } from '@/repos/transportQueries';
import { ACTIVITY_LABEL, type Activity } from '@/domain/labourLedger';
import { DIRECTION_LABEL } from '@/domain/transport';
import { milliToDecimal, paiseToDecimal } from '@/domain/money';

const METHODS = ['Cash', 'UPI', 'Bank', 'Cheque'];

export default function TripDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const undoable = useUndoable();
  const [pay, setPay] = useState(false);
  const { data, loading } = useDbQuery((db) => getTripDetail(db, id, todayIso()), [id]);
  if (!data) return <Screen>{loading ? <Loading /> : <EmptyState title="Not found" hint="This record may have been deleted." />}</Screen>;
  const { trip: t, payments, labour, labourCostPaise } = data;

  const remove = async () => {
    if (!(await confirm('Delete this trip?', 'Its payments and any stock it moved are removed too. You can undo right after.', 'Delete', true))) return;
    if (await undoable(() => deleteTrip(env, id), () => restoreTrip(env, id), 'Trip deleted')) router.back();
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Trip' }} />
      <Card style={{ padding: spacing.md, gap: 6 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ ...typo.headline, flex: 1 }} numberOfLines={2}>{t.partyName ?? DIRECTION_LABEL[t.direction]}</Text>
          <TripStatusChip status={t.status} />
        </Row>
        <KeyValue k="Date" v={dmy(t.date)} />
        <KeyValue k="Type" v={DIRECTION_LABEL[t.direction]} />
        {t.vehicleLabel ? <KeyValue k="Vehicle" v={t.vehicleLabel} /> : null}
        {t.driverName ? <KeyValue k="Driver" v={t.driverName} /> : null}
        {t.fromPlace || t.toPlace ? <KeyValue k="Route" v={[t.fromPlace, t.toPlace].filter(Boolean).join(' → ')} /> : null}
        {t.productName ? <KeyValue k="Load" v={`${t.productName}${t.quantityMilli ? ` · ${milliToDecimal(t.quantityMilli)} ${t.unit ?? ''}` : ''}`} /> : null}
        <KeyValue k="Stock" v={t.syncInventory ? 'Synced with inventory' : t.invoiceId || t.purchaseId ? 'Handled by the linked bill' : 'Not synced'} />
        {t.hasBill ? <KeyValue k="Transporter bill" v={t.billNo || 'Yes'} /> : null}
        {t.notes ? <KeyValue k="Notes" v={t.notes} /> : null}
      </Card>

      <SectionCard title="Transport cost" right={<Button compact onPress={() => router.push(`/transport/trip-form?id=${id}`)}>Edit</Button>}>
        <Row style={{ justifyContent: 'space-between' }}><Text>Cost</Text><Money paise={t.freightPaise} bold /></Row>
        <Row style={{ justifyContent: 'space-between' }}><Text>Paid</Text><Money paise={t.paidPaise} /></Row>
        <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontWeight: '700' }}>To pay</Text><Money paise={t.outstandingPaise} bold color={t.outstandingPaise ? colors.orange : colors.green} /></Row>
        {t.dueDate && t.outstandingPaise > 0 ? <Text style={{ color: t.status === 'overdue' ? colors.red : colors.muted, ...typo.caption }}>Pay by {dmy(t.dueDate)}{t.status === 'overdue' ? ' — overdue' : ''}</Text> : null}
        {t.freightPaise === 0 ? <Text style={{ color: colors.muted, ...typo.caption }}>No cost entered. Edit the trip to add one.</Text> : null}
        {t.outstandingPaise > 0 ? <Button mode="contained" icon="cash" onPress={() => setPay(true)}>Record payment</Button> : null}
      </SectionCard>

      <SectionCard title="Payments">
        {payments.length === 0 ? <Text style={{ color: colors.muted }}>No payments yet.</Text> : payments.map((p) => (
          <Row key={p.id} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ flex: 1 }}>{dmy(p.date)} · {p.method}{p.reference ? ` · ${p.reference}` : ''}</Text>
            <Money paise={p.amountPaise} bold />
            <Button compact onPress={() => void undoable(() => voidTripPayment(env, p.id), () => restoreTripPayment(env, p.id), 'Payment removed')}>Void</Button>
          </Row>
        ))}
      </SectionCard>

      {labour.length > 0 ? (
        <SectionCard title="Loading / unloading labour">
          {labour.map((l) => (
            <Row key={l.id} style={{ justifyContent: 'space-between' }}>
              <Text style={{ flex: 1 }}>{l.groupName} · {ACTIVITY_LABEL[l.activity as Activity] ?? l.activity} · {milliToDecimal(l.quantityMilli)} {l.unit}</Text>
              <Money paise={l.costPaise} />
            </Row>
          ))}
          <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontWeight: '700' }}>Labour total</Text><Money paise={labourCostPaise} bold /></Row>
        </SectionCard>
      ) : null}

      <Button mode="outlined" textColor={colors.red} onPress={() => void remove()}>Delete trip</Button>
      {pay ? <PayDialog tripId={id} due={t.outstandingPaise} onDismiss={() => setPay(false)} /> : null}
    </Screen>
  );
}

function PayDialog({ tripId, due, onDismiss }: { tripId: string; due: number; onDismiss: () => void }) {
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const [mode, setMode] = useState<'full' | 'part'>('full');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [method, setMethod] = useState('Cash');
  const [ref, setRef] = useState('');
  const save = async () => {
    const ok = await run(() => recordTripPayment(env, { tripId, date, amount: mode === 'full' ? paiseToDecimal(due) : amount, method, reference: ref }));
    if (ok) onDismiss();
  };
  return (
    <Portal>
      <Dialog visible onDismiss={onDismiss}>
        <Dialog.Title>Record payment</Dialog.Title>
        <Dialog.Content style={{ gap: 8 }}>
          <SegmentRow value={mode} onChange={setMode} options={[{ value: 'full', label: 'Pay in full' }, { value: 'part', label: 'Part payment' }]} />
          {mode === 'full' ? <Row style={{ justifyContent: 'space-between' }}><Text>Amount</Text><Money paise={due} bold /></Row>
            : <TextInput mode="outlined" dense label={`Amount ₹ (up to ${paiseToDecimal(due)})`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />}
          <DateField label="Paid on" value={date} onChange={setDate} />
          <SegmentRow horizontal value={method} onChange={setMethod} options={METHODS.map((m) => ({ value: m, label: m }))} />
          <TextInput mode="outlined" dense label="Reference (optional)" value={ref} onChangeText={setRef} />
        </Dialog.Content>
        <Dialog.Actions><Button onPress={onDismiss}>Cancel</Button><Button mode="contained" onPress={() => void save()}>Save</Button></Dialog.Actions>
      </Dialog>
    </Portal>
  );
}
