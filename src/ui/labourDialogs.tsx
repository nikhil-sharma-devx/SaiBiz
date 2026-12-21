import React, { useState } from 'react';
import { View } from 'react-native';
import { Dialog, Portal, Text, TextInput } from 'react-native-paper';
import { Row, SegmentRow, Button } from './components';
import { DateField } from './DateField';
import { PickerModal } from './PickerModal';
import { colors } from './theme';
import { dmy, todayIso, useAction, useDbQuery } from './hooks';
import { listTrips } from '@/repos/transportQueries';
import { useSession } from '@/state/session';
import { addLabourPayment, saveProduction } from '@/services/labourService';
import type { OpsSettings } from '@/services/opsSettings';
import { listProducts } from '@/repos/queries';
import type { GroupRow, ProductionRow } from '@/repos/labourQueries';
import { ACTIVITIES, PAYMENT_TYPES, isLoadingActivity, productionCostPaise, type Activity, type PaymentType } from '@/domain/labourLedger';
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
  const [activity, setActivity] = useState<Activity>(initial?.activity ?? 'production');
  const [tripId, setTripId] = useState<string | null>(initial?.tripId ?? null);
  const [pickTrip, setPickTrip] = useState(false);
  const { data: trips } = useDbQuery((db) => listTrips(db, todayIso()), []);

  const group = groups.find((g) => g.id === gid);
  const q = parseQtyToMilli(qty);
  const loading = isLoadingActivity(activity);
  const removal = activity === 'removal';
  const groupRate = (loading ? group?.loadingRatePaise : group?.defaultRatePaise) ?? 0;
  const ratePer = initial && initial.groupId === gid && initial.activity === activity ? initial.ratePer : (loading ? group?.loadingRatePer : group?.ratePer) ?? 1;
  const unitName = loading ? group?.loadingUnit || 'Trip' : group?.unit ?? '';
  const effRate = rate.trim() ? parseRupeesToPaise(rate) : (loading ? group?.loadingRatePaise : group?.defaultRatePaise) ?? 0;
  const cost = removal ? 0 : q && q > 0 && effRate ? productionCostPaise(q, effRate, ratePer) : null;
  const per = ratePer > 1 ? ` per ${ratePer}` : '';

  const save = async () => {
    const ok = await run(() => saveProduction(env, {
      id: initial?.id, groupId: gid, date, quantity: qty, ratePerUnit: rate, productId, productName, labourers,
      startTime: start, endTime: end, shift, notes, activity, tripId,
    }));
    if (ok) onDismiss();
  };

  return (
    <>
      <Portal>
        <Dialog visible onDismiss={onDismiss} style={{ maxHeight: '92%' }}>
          <Dialog.Title>{initial ? 'Edit work entry' : 'Log work'}</Dialog.Title>
          <Dialog.ScrollArea style={{ paddingHorizontal: 16 }}>
            <View style={{ gap: 8, paddingVertical: 8 }}>
              <GroupPicker groups={groups.filter((g) => g.isActive || g.id === initial?.groupId)} value={gid} onChange={(id) => { setGid(id); setRate(''); }} />
              <DateField label="Date" value={date} onChange={setDate} />
              <Text style={{ fontWeight: '700' }}>What did they do?</Text>
              <SegmentRow horizontal value={activity} onChange={(a) => { setActivity(a); setRate(''); }} options={ACTIVITIES.map((a) => ({ value: a.value, label: a.label }))} />
              <Text style={{ color: colors.muted, fontSize: 12 }}>{ACTIVITIES.find((a) => a.value === activity)?.hint}</Text>
              <Row>
                <View style={{ flex: 1.3 }}><TextInput mode="outlined" dense label={removal ? 'Bricks removed' : `Quantity${unitName ? ` (${unitName})` : ''}`} value={qty} onChangeText={setQty} keyboardType="decimal-pad" /></View>
                {removal ? null : <View style={{ flex: 1 }}><TextInput mode="outlined" dense label={`Rate ₹${per}`} placeholder={paiseToDecimal(groupRate)} value={rate} onChangeText={setRate} keyboardType="decimal-pad" /></View>}
              </Row>
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                {removal ? 'Included in the brick price: no extra pay.' : `${cost !== null ? `Labour cost ${formatINR(cost)}` : `Labour cost = quantity × rate${per}.`} ${rate.trim() ? 'Custom rate for this entry only.' : group && groupRate ? `Using the group's rate ₹${paiseToDecimal(groupRate)}.` : loading ? 'No loading rate set on the group: enter one here.' : ''}`}
              </Text>
              {loading ? <SegmentRow value={activity} onChange={setActivity} options={[{ value: 'loading', label: 'Loading' }, { value: 'unloading', label: 'Unloading' }]} /> : null}
              <TextInput mode="outlined" dense label={`How many labourers did this? (blank = marked present)`} value={labourers} onChangeText={setLabourers} keyboardType="number-pad" />
              {loading ? (
                <>
                  <TextInput mode="outlined" dense label="What was moved (optional)" value={productName} onChangeText={setProductName} />
                  <Button mode="outlined" icon="truck-outline" onPress={() => setPickTrip(true)} style={{ alignSelf: 'flex-start' }}>{tripId ? (trips?.find((t) => t.id === tripId)?.vehicleLabel ?? 'Linked trip') : 'Link to a transport trip (optional)'}</Button>
                  {tripId ? <Button compact onPress={() => setTripId(null)}>Remove trip link</Button> : null}
                </>
              ) : removal ? null : (
                <>
                  <Button mode="outlined" icon="package-variant" onPress={() => setPick(true)} style={{ alignSelf: 'flex-start' }}>{productId ? productName : 'Product (optional)'}</Button>
                  {!productId ? <TextInput mode="outlined" dense label="Or type what was made" value={productName} onChangeText={setProductName} /> : <Button compact onPress={() => { setProductId(null); setProductName(''); }}>Clear product</Button>}
                </>
              )}
              {settings.hourlyTracking ? (
                <Row>
                  <View style={{ flex: 1 }}><TextInput mode="outlined" dense label="From (09:00)" value={start} onChangeText={setStart} /></View>
                  <View style={{ flex: 1 }}><TextInput mode="outlined" dense label="To (13:00)" value={end} onChangeText={setEnd} /></View>
                </Row>
              ) : null}
              {settings.shiftTracking ? <TextInput mode="outlined" dense label="Shift (Morning / Evening…)" value={shift} onChangeText={setShift} /> : null}
              <TextInput mode="outlined" dense label="Notes (optional)" value={notes} onChangeText={setNotes} />
              {!loading && productId && !settings.linkProduction ? <Text style={{ color: colors.muted, fontSize: 12 }}>Stock is not added automatically. Turn on “Link production with inventory” in Labour settings if you want that.</Text> : null}
            </View>
          </Dialog.ScrollArea>
          <Dialog.Actions><Button onPress={onDismiss}>Cancel</Button><Button mode="contained" onPress={() => void save()}>Save</Button></Dialog.Actions>
        </Dialog>
      </Portal>
      <PickerModal visible={pickTrip} onDismiss={() => setPickTrip(false)} title="Transport trip" emptyHint="No trips yet."
        items={(trips ?? []).slice(0, 100).map((t) => ({ key: t.id, title: `${dmy(t.date)} · ${t.vehicleLabel ?? 'Trip'}`, subtitle: [t.partyName, t.productName].filter(Boolean).join(' · ') }))}
        onSelect={(k) => { setPickTrip(false); setTripId(k); }} />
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
