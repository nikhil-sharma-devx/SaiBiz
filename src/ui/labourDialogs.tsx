import React, { useState } from 'react';
import { View } from 'react-native';
import { Button, Dialog, Portal, Text, TextInput } from 'react-native-paper';
import { Row, SegmentRow } from './components';
import { DateField } from './DateField';
import { PickerModal } from './PickerModal';
import { colors } from './theme';
import { todayIso, useAction, useDbQuery } from './hooks';
import { useSession } from '@/state/session';
import { addLabourPayment, saveProduction } from '@/services/labourService';
import type { OpsSettings } from '@/services/opsSettings';
import { listProducts } from '@/repos/queries';
import type { GroupRow, ProductionRow } from '@/repos/labourQueries';
import { PAYMENT_TYPES, productionCostPaise, type PaymentType } from '@/domain/labourLedger';
import { formatINR, paiseToDecimal, parseQtyToMilli, parseRupeesToPaise, milliToDecimal } from '@/domain/money';

/** Quick-entry sheets used from the Labour hub, the group page and the production list: no extra screens to open. */

function GroupPicker({ groups, value, onChange }: { groups: GroupRow[]; value: string; onChange: (id: string) => void }) {
  if (groups.length <= 1) return <Text style={{ fontWeight: '700' }}>{groups[0]?.name ?? 'No labour group'}</Text>;
  return <SegmentRow horizontal value={value} onChange={onChange} options={groups.map((g) => ({ value: g.id, label: g.name }))} />;
}

type ProductionProps = { visible: boolean; onDismiss: () => void; groups: GroupRow[]; settings: OpsSettings; groupId?: string; initial?: ProductionRow | null };

/** Mounted only while open, so every opening starts from fresh values. */
export function ProductionDialog(props: ProductionProps) {
  return props.visible ? <ProductionForm {...props} /> : null;
}

function ProductionForm({ onDismiss, groups, settings, groupId, initial }: ProductionProps) {
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const { data: products } = useDbQuery((db) => listProducts(db, '', true), []);
  const [gid, setGid] = useState(initial?.groupId ?? groupId ?? groups.find((x) => x.isActive)?.id ?? '');
  const [date, setDate] = useState(initial?.date ?? todayIso());
  const [qty, setQty] = useState(initial ? milliToDecimal(initial.quantityMilli) : '');
  const [rate, setRate] = useState(initial ? paiseToDecimal(initial.ratePaise) : '');
  const [labourers, setLabourers] = useState(initial ? String(initial.labourers) : '');
  const [productId, setProductId] = useState<string | null>(initial?.productId ?? null);
  const [productName, setProductName] = useState(initial?.productName ?? '');
  const [start, setStart] = useState(initial?.startTime ?? '');
  const [end, setEnd] = useState(initial?.endTime ?? '');
  const [shift, setShift] = useState(initial?.shift ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [pick, setPick] = useState(false);

  const group = groups.find((g) => g.id === gid);
  const effRate = rate.trim() ? parseRupeesToPaise(rate) : group?.defaultRatePaise ?? 0;
  const q = parseQtyToMilli(qty);
  const cost = q && q > 0 && effRate ? productionCostPaise(q, effRate) : null;

  const save = async () => {
    const ok = await run(() => saveProduction(env, {
      id: initial?.id, groupId: gid, date, quantity: qty, ratePerUnit: rate, productId, productName, labourers,
      startTime: start, endTime: end, shift, notes,
    }));
    if (ok) onDismiss();
  };

  return (
    <>
      <Portal>
        <Dialog visible onDismiss={onDismiss} style={{ maxHeight: '92%' }}>
          <Dialog.Title>{initial ? 'Edit production' : 'Add production'}</Dialog.Title>
          <Dialog.ScrollArea style={{ paddingHorizontal: 16 }}>
            <View style={{ gap: 8, paddingVertical: 8 }}>
              <GroupPicker groups={groups.filter((g) => g.isActive || g.id === initial?.groupId)} value={gid} onChange={(id) => { setGid(id); setRate(''); }} />
              <DateField label="Date" value={date} onChange={setDate} />
              <Row>
                <View style={{ flex: 1.3 }}><TextInput mode="outlined" dense label={`Quantity${group ? ` (${group.unit})` : ''}`} value={qty} onChangeText={setQty} keyboardType="decimal-pad" /></View>
                <View style={{ flex: 1 }}><TextInput mode="outlined" dense label="Rate ₹" placeholder={group ? paiseToDecimal(group.defaultRatePaise) : ''} value={rate} onChangeText={setRate} keyboardType="decimal-pad" /></View>
              </Row>
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                {cost !== null ? `Labour cost ${formatINR(cost)}` : 'Labour cost = quantity × rate.'} {rate.trim() ? 'Custom rate for this entry only.' : group ? `Using the group's rate ₹${paiseToDecimal(group.defaultRatePaise)}.` : ''}
              </Text>
              <TextInput mode="outlined" dense label="Labourers working (blank = marked present)" value={labourers} onChangeText={setLabourers} keyboardType="number-pad" />
              <Button mode="outlined" icon="package-variant" onPress={() => setPick(true)} style={{ alignSelf: 'flex-start' }}>{productId ? productName : 'Product (optional)'}</Button>
              {!productId ? <TextInput mode="outlined" dense label="Or type what was made" value={productName} onChangeText={setProductName} /> : <Button compact onPress={() => { setProductId(null); setProductName(''); }}>Clear product</Button>}
              {settings.hourlyTracking ? (
                <Row>
                  <View style={{ flex: 1 }}><TextInput mode="outlined" dense label="From (09:00)" value={start} onChangeText={setStart} /></View>
                  <View style={{ flex: 1 }}><TextInput mode="outlined" dense label="To (13:00)" value={end} onChangeText={setEnd} /></View>
                </Row>
              ) : null}
              {settings.shiftTracking ? <TextInput mode="outlined" dense label="Shift (Morning / Evening…)" value={shift} onChangeText={setShift} /> : null}
              <TextInput mode="outlined" dense label="Notes (optional)" value={notes} onChangeText={setNotes} />
              {productId && !settings.linkProduction ? <Text style={{ color: colors.muted, fontSize: 12 }}>Stock is not added automatically. Turn on “Link production with inventory” in Labour settings if you want that.</Text> : null}
            </View>
          </Dialog.ScrollArea>
          <Dialog.Actions><Button onPress={onDismiss}>Cancel</Button><Button mode="contained" onPress={() => void save()}>Save</Button></Dialog.Actions>
        </Dialog>
      </Portal>
      <PickerModal visible={pick} onDismiss={() => setPick(false)} title="Product made" emptyHint="No products yet."
        items={(products ?? []).map((p) => ({ key: p.id as string, title: p.name as string, subtitle: p.uom as string }))}
        onSelect={(k) => { const p = products?.find((x) => x.id === k); setPick(false); if (p) { setProductId(p.id as string); setProductName(p.name as string); } }} />
    </>
  );
}

type PayProps = { visible: boolean; onDismiss: () => void; groups: GroupRow[]; groupId?: string; balancePaise?: number };

/** Mounted only while open, so every opening starts from fresh values. */
export function LabourPaymentDialog(props: PayProps) {
  return props.visible ? <PaymentForm {...props} /> : null;
}

function PaymentForm({ onDismiss, groups, groupId, balancePaise }: PayProps) {
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const owed = !!balancePaise && balancePaise > 0;
  const [gid, setGid] = useState(groupId ?? groups.find((x) => x.isActive)?.id ?? '');
  const [date, setDate] = useState(todayIso());
  const [amount, setAmount] = useState(owed ? paiseToDecimal(balancePaise!) : '');
  const [method, setMethod] = useState('Cash');
  const [type, setType] = useState<PaymentType>(owed ? 'settlement' : 'regular');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');

  const save = async () => {
    const ok = await run(() => addLabourPayment(env, { groupId: gid, date, amount, method, reference, type, notes }));
    if (ok) onDismiss();
  };

  return (
    <Portal>
      <Dialog visible onDismiss={onDismiss} style={{ maxHeight: '92%' }}>
        <Dialog.Title>Record payment</Dialog.Title>
        <Dialog.ScrollArea style={{ paddingHorizontal: 16 }}>
          <View style={{ gap: 8, paddingVertical: 8 }}>
            <GroupPicker groups={groups.filter((g) => g.isActive || g.id === groupId)} value={gid} onChange={setGid} />
            <DateField label="Date" value={date} onChange={setDate} />
            <TextInput mode="outlined" dense label="Amount paid ₹" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
            <Text style={{ color: colors.muted, fontSize: 12 }}>Pay any amount, any time. More than is owed becomes an advance and carries forward.</Text>
            <SegmentRow horizontal value={type} onChange={setType} options={PAYMENT_TYPES.map((t) => ({ value: t, label: t[0]!.toUpperCase() + t.slice(1) }))} />
            <SegmentRow horizontal value={['Cash', 'UPI', 'Bank transfer'].includes(method) ? method : 'Other'} onChange={(m) => setMethod(m === 'Other' ? '' : m)} options={['Cash', 'UPI', 'Bank transfer', 'Other'].map((m) => ({ value: m, label: m }))} />
            {!['Cash', 'UPI', 'Bank transfer'].includes(method) ? <TextInput mode="outlined" dense label="Method" value={method} onChangeText={setMethod} /> : null}
            <TextInput mode="outlined" dense label="Reference / UTR (optional)" value={reference} onChangeText={setReference} />
            <TextInput mode="outlined" dense label="Notes (optional)" value={notes} onChangeText={setNotes} />
          </View>
        </Dialog.ScrollArea>
        <Dialog.Actions><Button onPress={onDismiss}>Cancel</Button><Button mode="contained" onPress={() => void save()}>Save payment</Button></Dialog.Actions>
      </Dialog>
    </Portal>
  );
}
