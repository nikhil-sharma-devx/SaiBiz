import React, { useState } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Dialog, Portal, Text, TextInput } from 'react-native-paper';
import { Card, KeyValue, Loading, Money, Row, Screen, SectionCard, SegmentRow, Button, EmptyState } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { TripStatusChip } from '@/ui/transportBits';
import { colors, spacing, typo } from '@/ui/theme';
import { dmy, todayIso, useAction, useDbQuery, useUndoable, confirm } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { BILL_TYPES, deleteBill, recordBillPayment, restoreBill, restoreBillPayment, voidBillPayment } from '@/services/utilityService';
import { getBillDetail } from '@/repos/costingQueries';
import { milliToDecimal, paiseToDecimal } from '@/domain/money';

const METHODS = ['Cash', 'UPI', 'Bank', 'Cheque'];

export default function BillDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const undoable = useUndoable();
  const [pay, setPay] = useState(false);
  const { data, loading } = useDbQuery((db) => getBillDetail(db, id, todayIso()), [id]);
  if (!data) return <Screen>{loading ? <Loading /> : <EmptyState title="Not found" hint="This record may have been deleted." />}</Screen>;
  const { bill: b, payments } = data;
  const remove = async () => {
    if (!(await confirm('Delete this bill?', 'Its payments are removed too. You can undo right after.', 'Delete', true))) return;
    if (await undoable(() => deleteBill(env, id), () => restoreBill(env, id), 'Bill deleted')) router.back();
  };
  return (
    <Screen>
      <Stack.Screen options={{ title: BILL_TYPES.find((t) => t.value === b.type)?.label ?? 'Bill' }} />
      <Card style={{ padding: spacing.md, gap: 6 }}>
        <Row style={{ justifyContent: 'space-between' }}><Money paise={b.amountPaise} bold size={24} /><TripStatusChip status={b.status} /></Row>
        <KeyValue k="Received on" v={dmy(b.billDate)} />
        {b.dueDate ? <KeyValue k="Last date to pay" v={dmy(b.dueDate)} /> : null}
        {b.periodFrom && b.periodTo ? <KeyValue k="Billing period" v={`${dmy(b.periodFrom)} to ${dmy(b.periodTo)}`} /> : null}
        {b.unitsMilli > 0 ? <KeyValue k="Units" v={milliToDecimal(b.unitsMilli)} /> : null}
        {b.billNo ? <KeyValue k="Bill number" v={b.billNo} /> : null}
        {b.lastPaidOn ? <KeyValue k="Last paid on" v={dmy(b.lastPaidOn)} /> : null}
        {b.notes ? <KeyValue k="Notes" v={b.notes} /> : null}
      </Card>
      <SectionCard title="Payment" right={<Button compact onPress={() => router.push(`/bills/form?id=${id}`)}>Edit</Button>}>
        <Row style={{ justifyContent: 'space-between' }}><Text>Paid</Text><Money paise={b.paidPaise} /></Row>
        <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontWeight: '700' }}>To pay</Text><Money paise={b.outstandingPaise} bold color={b.outstandingPaise ? colors.orange : colors.green} /></Row>
        {b.dueDate && b.outstandingPaise > 0 ? <Text style={{ color: b.status === 'overdue' ? colors.red : colors.muted, ...typo.caption }}>Pay by {dmy(b.dueDate)}{b.status === 'overdue' ? ' — overdue' : ''}</Text> : null}
        {b.outstandingPaise > 0 ? <Button mode="contained" icon="cash" onPress={() => setPay(true)}>Record payment</Button> : null}
      </SectionCard>
      <SectionCard title="Payments">
        {payments.length === 0 ? <Text style={{ color: colors.muted }}>No payments yet.</Text> : payments.map((p) => (
          <Row key={p.id} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ flex: 1 }}>{dmy(p.date)} · {p.method}{p.reference ? ` · ${p.reference}` : ''}</Text>
            <Money paise={p.amountPaise} bold />
            <Button compact onPress={() => void undoable(() => voidBillPayment(env, p.id), () => restoreBillPayment(env, p.id), 'Payment removed')}>Void</Button>
          </Row>
        ))}
      </SectionCard>
      <Button mode="outlined" textColor={colors.red} onPress={() => void remove()}>Delete bill</Button>
      {pay ? <PayDialog billId={id} due={b.outstandingPaise} onDismiss={() => setPay(false)} /> : null}
    </Screen>
  );
}

function PayDialog({ billId, due, onDismiss }: { billId: string; due: number; onDismiss: () => void }) {
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const [mode, setMode] = useState<'full' | 'part'>('full');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [method, setMethod] = useState('Cash');
  const [ref, setRef] = useState('');
  const save = async () => {
    const ok = await run(() => recordBillPayment(env, { billId, date, amount: mode === 'full' ? paiseToDecimal(due) : amount, method, reference: ref }));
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
