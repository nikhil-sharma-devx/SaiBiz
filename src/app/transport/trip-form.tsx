import React, { useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Switch, Text, TextInput } from 'react-native-paper';
import { Loading, Row, Screen, SectionCard, SegmentRow, Button } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { PickerModal } from '@/ui/PickerModal';
import { dmy, todayIso, useAction, useDbQuery, useDiscardGuard } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { saveTrip } from '@/services/transportService';
import { getOpsSettings } from '@/services/opsSettings';
import { getTripDetail, linkableInvoices, linkablePurchases, listVehicles, type TripRow } from '@/repos/transportQueries';
import { listProducts } from '@/repos/queries';
import { loadPercent, type TripDirection } from '@/domain/transport';
import { milliToDecimal, paiseToDecimal, parseQtyToMilli } from '@/domain/money';
import { colors, typo } from '@/ui/theme';

export default function TripFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data } = useDbQuery(async (db) => ({
    trip: id ? (await getTripDetail(db, id, todayIso()))?.trip ?? null : null, vehicles: await listVehicles(db, false), ops: await getOpsSettings(db),
    products: await listProducts(db, '', true), invoices: await linkableInvoices(db), purchases: await linkablePurchases(db),
  }), [id]);
  if (!data) return <Screen><Loading /></Screen>;
  return <TripForm id={id} trip={data.trip} data={data} />;
}

type Data = { vehicles: Awaited<ReturnType<typeof listVehicles>>; ops: Awaited<ReturnType<typeof getOpsSettings>>; products: Awaited<ReturnType<typeof listProducts>>; invoices: Awaited<ReturnType<typeof linkableInvoices>>; purchases: Awaited<ReturnType<typeof linkablePurchases>> };

function TripForm({ id, trip: t, data }: { id?: string; trip: TripRow | null; data: Data }) {
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const [dirty, setDirty] = useState(false);
  const allowLeave = useDiscardGuard(dirty);
  const [f, setF] = useState({
    date: t?.date ?? todayIso(), direction: (t?.direction ?? 'outward') as TripDirection, vehicleId: t?.vehicleId ?? null as string | null, driver: t?.driverName ?? '',
    invoiceId: t?.invoiceId ?? null as string | null, purchaseId: t?.purchaseId ?? null as string | null, party: t?.partyName ?? '', from: t?.fromPlace ?? '', to: t?.toPlace ?? '',
    productId: t?.productId ?? null as string | null, productName: t?.productName ?? '', qty: t?.quantityMilli ? milliToDecimal(t.quantityMilli) : '', unit: t?.unit ?? '',
    freight: t?.freightPaise ? paiseToDecimal(t.freightPaise) : '', due: t?.dueDate ?? '', hasBill: t?.hasBill ?? false, billNo: t?.billNo ?? '',
    sync: t ? t.syncInventory : data.ops.linkTransport, notes: t?.notes ?? '',
  });
  const [pick, setPick] = useState<null | 'vehicle' | 'product' | 'invoice' | 'purchase'>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setDirty(true); setF((p) => ({ ...p, [k]: v })); };

  const vehicle = data.vehicles.find((v) => v.id === f.vehicleId);
  const linked = !!f.invoiceId || !!f.purchaseId;
  const pct = vehicle ? loadPercent(parseQtyToMilli(f.qty || '0') ?? 0, vehicle.capacityMilli) : null;
  const overload = pct !== null && pct > 100 && (f.unit || '').toLowerCase() === vehicle?.capacityUnit.toLowerCase();

  const save = async () => {
    const ok = await run(() => saveTrip(env, {
      id, date: f.date, direction: f.direction, vehicleId: f.vehicleId, driverName: f.driver, invoiceId: f.invoiceId, purchaseId: f.purchaseId, partyName: f.party, fromPlace: f.from, toPlace: f.to,
      productId: f.productId, productName: f.productName, quantity: f.qty, unit: f.unit, freight: f.freight, dueDate: f.due, hasBill: f.hasBill, billNo: f.billNo, syncInventory: f.sync, notes: f.notes,
    }));
    if (ok) { allowLeave(); router.back(); }
  };

  return (
    <Screen footer={<Button mode="contained" onPress={() => void save()}>Save trip</Button>}>
      <Stack.Screen options={{ title: id ? 'Edit trip' : 'New trip' }} />
      <SectionCard title="Trip">
        <SegmentRow value={f.direction} onChange={(d) => { setDirty(true); setF((p) => ({ ...p, direction: d, invoiceId: null, purchaseId: null })); }} options={[{ value: 'outward', label: 'Delivery (sales)' }, { value: 'inward', label: 'Incoming (purchase)' }]} />
        <DateField label="Trip date" value={f.date} onChange={(v) => set('date', v)} />
        <Button mode="outlined" icon="truck-outline" onPress={() => setPick('vehicle')} style={{ alignSelf: 'flex-start' }}>{vehicle ? `${vehicle.registrationNo ?? vehicle.vehicleType}${vehicle.capacityText ? ` · ${vehicle.capacityText}` : ''}` : 'Choose vehicle'}</Button>
        {data.vehicles.length === 0 ? <Button compact onPress={() => router.push('/transport/vehicle-form')}>Add a vehicle first</Button> : null}
        <TextInput mode="outlined" label="Driver (optional)" value={f.driver} onChangeText={(v) => set('driver', v)} autoCapitalize="words" />
      </SectionCard>

      <SectionCard title={f.direction === 'outward' ? 'Delivered to' : 'Received from'}>
        <Button mode="outlined" icon="file-document-outline" onPress={() => setPick(f.direction === 'outward' ? 'invoice' : 'purchase')} style={{ alignSelf: 'flex-start' }}>
          {f.invoiceId ? `Invoice: ${data.invoices.find((i) => i.id === f.invoiceId)?.invoice_number ?? 'Draft'}` : f.purchaseId ? `Purchase: ${String(data.purchases.find((p) => p.id === f.purchaseId)?.supplier_invoice_no ?? 'bill')}` : f.direction === 'outward' ? 'Link to an invoice (optional)' : 'Link to a purchase bill (optional)'}
        </Button>
        {linked ? <Button compact onPress={() => { setDirty(true); setF((p) => ({ ...p, invoiceId: null, purchaseId: null })); }}>Remove link</Button> : null}
        <TextInput mode="outlined" label={f.direction === 'outward' ? 'Customer / party name' : 'Supplier / party name'} value={f.party} onChangeText={(v) => set('party', v)} autoCapitalize="words" />
        <Row>
          <TextInput mode="outlined" label="From" value={f.from} onChangeText={(v) => set('from', v)} style={{ flex: 1 }} />
          <TextInput mode="outlined" label="To" value={f.to} onChangeText={(v) => set('to', v)} style={{ flex: 1 }} />
        </Row>
      </SectionCard>

      <SectionCard title="Load">
        <Button mode="outlined" icon="package-variant" onPress={() => setPick('product')} style={{ alignSelf: 'flex-start' }}>{f.productId ? f.productName : 'Product (optional)'}</Button>
        {!f.productId ? <TextInput mode="outlined" label="Or type what was carried" value={f.productName} onChangeText={(v) => set('productName', v)} /> : <Button compact onPress={() => { setDirty(true); setF((p) => ({ ...p, productId: null, productName: '' })); }}>Clear product</Button>}
        <Row>
          <TextInput mode="outlined" label="Quantity" value={f.qty} onChangeText={(v) => set('qty', v)} keyboardType="decimal-pad" style={{ flex: 1.3 }} />
          <TextInput mode="outlined" label="Unit" value={f.unit} onChangeText={(v) => set('unit', v)} style={{ flex: 1 }} />
        </Row>
        {pct !== null ? <Text style={{ color: overload ? colors.red : colors.muted, ...typo.caption }}>{pct}% of the vehicle capacity: {vehicle!.capacityText}{overload ? ' — above its capacity' : ''}</Text> : null}
        <View>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <Text style={{ flex: 1 }}><Text style={{ fontWeight: '700' }}>Sync with inventory</Text>{'\n'}<Text style={{ color: colors.muted, ...typo.caption }}>{linked ? 'Not needed: the linked bill already updates stock.' : f.direction === 'outward' ? 'Takes this quantity out of stock.' : 'Adds this quantity to stock.'}</Text></Text>
            <Switch value={f.sync && !linked} disabled={linked} onValueChange={(v) => set('sync', v)} />
          </Row>
        </View>
      </SectionCard>

      <SectionCard title="Transport cost">
        <TextInput mode="outlined" label="Cost ₹ (leave blank if none)" value={f.freight} onChangeText={(v) => set('freight', v)} keyboardType="decimal-pad" />
        <DateField label="Pay by (optional)" value={f.due} onChange={(v) => set('due', v)} optional />
        <Text style={{ color: colors.muted, ...typo.caption }}>Payments are added on the trip page: in full, or part now and the rest on a later date.</Text>
        <Row style={{ justifyContent: 'space-between' }}><Text>Transporter gave a bill</Text><Switch value={f.hasBill} onValueChange={(v) => set('hasBill', v)} /></Row>
        {f.hasBill ? <TextInput mode="outlined" label="Their bill number" value={f.billNo} onChangeText={(v) => set('billNo', v)} /> : null}
        <Text style={{ color: colors.muted, ...typo.caption }}>This is only for your own tracking. It never uses your invoice numbers.</Text>
        <TextInput mode="outlined" label="Notes" value={f.notes} onChangeText={(v) => set('notes', v)} multiline />
      </SectionCard>

      <PickerModal visible={pick === 'vehicle'} onDismiss={() => setPick(null)} title="Vehicle" emptyHint="No vehicles yet."
        items={data.vehicles.map((v) => ({ key: v.id, title: `${v.registrationNo ?? v.vehicleType}${v.capacityText ? ` · ${v.capacityText}` : ''}`, subtitle: v.ownerType === 'hired' ? v.transporterName ?? 'Hired' : 'Own' }))}
        onSelect={(k) => { setPick(null); set('vehicleId', k); }} />
      <PickerModal visible={pick === 'product'} onDismiss={() => setPick(null)} title="Product" emptyHint="No products yet."
        items={data.products.map((p) => ({ key: p.id as string, title: p.name as string, subtitle: p.uom as string }))}
        onSelect={(k) => { const p = data.products.find((x) => x.id === k); setPick(null); if (p) { setDirty(true); setF((s) => ({ ...s, productId: p.id as string, productName: p.name as string, unit: s.unit || (p.uom as string) })); } }} />
      <PickerModal visible={pick === 'invoice'} onDismiss={() => setPick(null)} title="Sales invoice" emptyHint="No invoices yet."
        items={data.invoices.map((i) => ({ key: i.id as string, title: `${(i.invoice_number as string) ?? 'Draft'} · ${i.buyer_name as string}`, subtitle: dmy(i.invoice_date as string) }))}
        onSelect={(k) => { const i = data.invoices.find((x) => x.id === k); setPick(null); if (i) { setDirty(true); setF((s) => ({ ...s, invoiceId: k, purchaseId: null, party: s.party || (i.buyer_name as string) })); } }} />
      <PickerModal visible={pick === 'purchase'} onDismiss={() => setPick(null)} title="Purchase bill" emptyHint="No purchase bills yet."
        items={data.purchases.map((p) => ({ key: p.id as string, title: `${(p.supplier_invoice_no as string) ?? 'Bill'} · ${(p.supplier_name as string) ?? ''}`, subtitle: dmy(p.purchase_date as string) }))}
        onSelect={(k) => { const p = data.purchases.find((x) => x.id === k); setPick(null); if (p) { setDirty(true); setF((s) => ({ ...s, purchaseId: k, invoiceId: null, party: s.party || ((p.supplier_name as string) ?? '') })); } }} />
    </Screen>
  );
}
