import React, { useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Button, Dialog, Portal, Text, TextInput } from 'react-native-paper';
import { Card, Chip, EmptyState, KeyValue, Loading, Money, Row, Screen, SectionCard } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { colors, spacing } from '@/ui/theme';
import { confirm, dmy, todayIso, useAction, useDbQuery } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { addPayment, addWork, archiveLabourer, parseBricks, voidEntry } from '@/services/labourService';
import { labourLedger, labourSummaries } from '@/repos/labourQueries';
import { formatINR, paiseToDecimal, parseRupeesToPaise } from '@/domain/money';

type Mode = 'work' | 'payment';

export default function LabourerDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const { data } = useDbQuery(async (db) => ({
    l: (await labourSummaries(db, true)).find((x) => x.id === id) ?? null,
    entries: await labourLedger(db, id),
  }), [id]);
  const [mode, setMode] = useState<Mode | null>(null);
  const [date, setDate] = useState(todayIso());
  const [bricks, setBricks] = useState('');
  const [rate, setRate] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('Cash');
  const [notes, setNotes] = useState('');

  if (!data) return <Screen><Loading /></Screen>;
  const { l, entries } = data;
  if (!l) return <Screen><EmptyState title="Labourer not found" /></Screen>;

  const start = (m: Mode) => {
    setDate(todayIso()); setBricks(''); setNotes(''); setMethod('Cash');
    setRate(l.ratePaise ? paiseToDecimal(l.ratePaise) : '');
    setAmount(m === 'payment' && l.balancePaise > 0 ? paiseToDecimal(l.balancePaise) : '');
    setMode(m);
  };
  const save = async () => {
    const ok = await run(() => (mode === 'work'
      ? addWork(env, { labourerId: id, date, bricks, ratePerBrick: rate, notes })
      : addPayment(env, { labourerId: id, date, amount, method, notes })));
    if (ok) setMode(null);
  };
  const liveTotal = mode === 'work' && parseBricks(bricks) && parseRupeesToPaise(rate) ? parseBricks(bricks)! * parseRupeesToPaise(rate)! : null;

  return (
    <Screen footer={
      <Row>
        <Button mode="outlined" icon="brick" onPress={() => start('work')} style={{ flex: 1 }}>Add bricks</Button>
        <Button mode="contained" icon="cash" onPress={() => start('payment')} style={{ flex: 1 }}>Pay</Button>
      </Row>}>
      <Stack.Screen options={{ title: l.name }} />
      <Card style={{ marginBottom: spacing.md }}>
        <KeyValue k="Total bricks" v={l.bricks.toLocaleString('en-IN')} />
        <KeyValue k="Earned" v={formatINR(l.earnedPaise)} />
        <KeyValue k="Paid" v={<Money paise={l.paidPaise} color={colors.green} />} />
        <KeyValue k={l.balancePaise < 0 ? 'Advance given' : 'Still to pay'} v={<Money paise={Math.abs(l.balancePaise)} bold color={l.balancePaise > 0 ? colors.orange : colors.green} />} />
        {l.phone ? <Text style={{ color: colors.muted, marginTop: 4 }}>{l.phone}</Text> : null}
        {l.archived ? <Chip label="Archived" tone="gray" /> : null}
      </Card>

      <SectionCard title="History">
        {entries.length === 0 ? <Text style={{ color: colors.muted }}>No entries yet. Use “Add bricks” when bricks are made and “Pay” when you pay.</Text> : entries.map((e) => (
          <Row key={e.id as string} style={{ justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 6 }}>
            <Text style={{ flex: 1 }}>
              <Text style={{ fontWeight: '600' }}>{e.entry_type === 'work' ? `${(e.bricks as number).toLocaleString('en-IN')} bricks × ${formatINR(e.rate_paise as number)}` : `Paid · ${String(e.method ?? 'Cash')}`}</Text>
              {'\n'}<Text style={{ color: colors.muted, fontSize: 12 }}>{dmy(e.entry_date as string)}{e.notes ? ` · ${String(e.notes)}` : ''}</Text>
            </Text>
            <Money paise={e.amount_paise as number} bold color={e.entry_type === 'work' ? colors.text : colors.green} />
            <Button compact textColor={colors.red} onPress={async () => { if (await confirm('Remove this entry?', 'The balance is recalculated without it.', 'Remove', true)) await run(() => voidEntry(env, e.id as string)); }}>Remove</Button>
          </Row>
        ))}
      </SectionCard>
      <Button mode="text" onPress={() => void run(() => archiveLabourer(env, id, !l.archived))}>{l.archived ? 'Unarchive labourer' : 'Archive labourer'}</Button>

      <Portal>
        <Dialog visible={mode !== null} onDismiss={() => setMode(null)}>
          <Dialog.Title>{mode === 'work' ? 'Bricks made' : 'Payment to labourer'}</Dialog.Title>
          <Dialog.Content style={{ gap: 8 }}>
            <DateField label="Date" value={date} onChange={setDate} />
            {mode === 'work' ? (
              <>
                <TextInput mode="outlined" dense label="Number of bricks" value={bricks} onChangeText={setBricks} keyboardType="number-pad" />
                <TextInput mode="outlined" dense label="Rate per brick ₹" value={rate} onChangeText={setRate} keyboardType="decimal-pad" />
                {liveTotal !== null ? <Text style={{ fontWeight: '700' }}>Amount earned: {formatINR(liveTotal)}</Text> : null}
              </>
            ) : (
              <>
                <TextInput mode="outlined" dense label="Amount paid ₹" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
                <TextInput mode="outlined" dense label="Method (Cash / UPI / …)" value={method} onChangeText={setMethod} />
              </>
            )}
            <TextInput mode="outlined" dense label="Notes (optional)" value={notes} onChangeText={setNotes} />
          </Dialog.Content>
          <Dialog.Actions><Button onPress={() => setMode(null)}>Cancel</Button><Button mode="contained" onPress={() => void save()}>Save</Button></Dialog.Actions>
        </Dialog>
      </Portal>
    </Screen>
  );
}
