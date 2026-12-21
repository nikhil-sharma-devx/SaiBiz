import React, { useState } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Text, TextInput } from 'react-native-paper';
import { Loading, Screen, SectionCard, SegmentRow, Button } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { colors, typo } from '@/ui/theme';
import { todayIso, useAction, useDbQuery, useDiscardGuard } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { BILL_TYPES, saveBill, type BillType } from '@/services/utilityService';
import { getBillDetail, type BillRow } from '@/repos/costingQueries';
import { milliToDecimal, paiseToDecimal } from '@/domain/money';

export default function BillFormScreen() {
  const { id, type } = useLocalSearchParams<{ id?: string; type?: string }>();
  const { data } = useDbQuery(async (db) => ({ bill: id ? (await getBillDetail(db, id, todayIso()))?.bill ?? null : null }), [id]);
  if (!data) return <Screen><Loading /></Screen>;
  return <BillForm id={id} bill={data.bill} initialType={(BILL_TYPES.some((t) => t.value === type) ? type : 'electricity') as BillType} />;
}

function BillForm({ id, bill: b, initialType }: { id?: string; bill: BillRow | null; initialType: BillType }) {
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const [dirty, setDirty] = useState(false);
  const allowLeave = useDiscardGuard(dirty);
  const [f, setF] = useState({
    type: (b?.type ?? initialType) as BillType, billNo: b?.billNo ?? '', billDate: b?.billDate ?? todayIso(), from: b?.periodFrom ?? '', to: b?.periodTo ?? '',
    units: b?.unitsMilli ? milliToDecimal(b.unitsMilli) : '', amount: b ? paiseToDecimal(b.amountPaise) : '', due: b?.dueDate ?? '', notes: b?.notes ?? '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setDirty(true); setF((p) => ({ ...p, [k]: v })); };
  const save = async () => {
    const ok = await run(() => saveBill(env, { id, type: f.type, billNo: f.billNo, billDate: f.billDate, periodFrom: f.from, periodTo: f.to, units: f.units, amount: f.amount, dueDate: f.due, notes: f.notes }));
    if (ok) { allowLeave(); router.back(); }
  };
  const unitWord = f.type === 'electricity' ? 'Units used (kWh)' : 'Quantity used';
  return (
    <Screen footer={<Button mode="contained" onPress={() => void save()}>Save bill</Button>}>
      <Stack.Screen options={{ title: id ? 'Edit bill' : 'New bill' }} />
      <SectionCard title="Bill">
        <SegmentRow horizontal value={f.type} onChange={(t) => set('type', t)} options={BILL_TYPES.map((t) => ({ value: t.value, label: t.label }))} />
        <TextInput mode="outlined" label="Amount ₹ *" value={f.amount} onChangeText={(v) => set('amount', v)} keyboardType="decimal-pad" />
        <TextInput mode="outlined" label={`${unitWord} (optional)`} value={f.units} onChangeText={(v) => set('units', v)} keyboardType="decimal-pad" />
        <TextInput mode="outlined" label="Bill number (optional)" value={f.billNo} onChangeText={(v) => set('billNo', v)} />
      </SectionCard>
      <SectionCard title="Dates">
        <DateField label="Bill received on *" value={f.billDate} onChange={(v) => set('billDate', v)} />
        <DateField label="Last date to pay (optional)" value={f.due} onChange={(v) => set('due', v)} optional />
        <DateField label="Billing period from (optional)" value={f.from} onChange={(v) => set('from', v)} optional />
        <DateField label="Billing period to (optional)" value={f.to} onChange={(v) => set('to', v)} optional />
        <Text style={{ color: colors.muted, ...typo.caption }}>With a billing period, brick costing spreads the bill evenly over those days. Without one, it counts on the received date.</Text>
      </SectionCard>
      <SectionCard title="Notes"><TextInput mode="outlined" label="Notes" value={f.notes} onChangeText={(v) => set('notes', v)} multiline /></SectionCard>
    </Screen>
  );
}
