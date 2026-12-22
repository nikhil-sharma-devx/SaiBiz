import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { HelperText, Text, TextInput } from 'react-native-paper';
import { Card, KeyValue, Money, Row, Screen, SectionCard, SegmentRow, Button } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { InfoTip } from '@/ui/InfoTip';
import { PickerModal } from '@/ui/PickerModal';
import { colors, spacing, typo } from '@/ui/theme';
import { confirm, todayIso, useAction, useDbQuery, useSingleFlight } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { getRow, type Plain } from '@/db/rowStore';
import { formatINR, parseQtyToMilli, parseRupeesToPaise, paiseToDecimal } from '@/domain/money';
import { ITC_LABELS, type ItcStatus } from '@/domain/purchaseCalc';
import { finalizePurchase, getPurchaseFull, previewPurchase, savePurchaseDraft, type PurchaseInput, type PurchaseItemInput } from '@/services/purchaseService';
import type { Row as DbRow } from '@/db/types';

interface Line { key: string; id?: string; productId: string | null; name: string; hsn: string; uom: string; qty: string; rate: string; discount: string; gst: string; itc: ItcStatus }
const GST_CHOICES = ['0', '5', '12', '18', '28'];
const newLine = (): Line => ({ key: Math.random().toString(36).slice(2), productId: null, name: '', hsn: '', uom: 'Pcs', qty: '', rate: '', discount: '', gst: '5', itc: 'pending' });
const ITC_OPTIONS = (['pending', 'eligible', 'ineligible'] as ItcStatus[]).map((v) => ({ value: v, label: ITC_LABELS[v] }));

export default function PurchaseEdit() {
  const { id, supplierId: presetSupplier } = useLocalSearchParams<{ id?: string; supplierId?: string }>();
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const [supplierId, setSupplierId] = useState<string | null>(presetSupplier ?? null);
  const [billNo, setBillNo] = useState('');
  const [date, setDate] = useState(todayIso());
  const [due, setDue] = useState('');
  const [lines, setLines] = useState<Line[]>([newLine()]);
  const [other, setOther] = useState('');
  const [roundOff, setRoundOff] = useState('');
  const [notes, setNotes] = useState('');
  const [pickSupplier, setPickSupplier] = useState(false);
  const [pickProduct, setPickProduct] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(!id);

  const { data } = useDbQuery(async (db) => ({
    suppliers: await db.all<{ id: string; name: string; gstin: string | null; state_code: string | null; registration_type: string }>(`SELECT id, name, gstin, state_code, registration_type FROM suppliers WHERE deleted_at IS NULL AND archived = 0 ORDER BY name COLLATE NOCASE`),
    products: await db.all<DbRow>(`SELECT id, name, hsn, uom, gst_rate_bp FROM products WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE`),
    company: await getRow(db, 'companies', (await db.first<{ id: string }>(`SELECT id FROM companies WHERE deleted_at IS NULL ORDER BY created_at LIMIT 1`))?.id ?? ''),
    existing: id ? await getPurchaseFull(db, id) : null,
  }), [id]);

  if (data?.existing && !loaded) {
    const p = data.existing.purchase;
    setSupplierId(p.supplier_id as string | null); setBillNo((p.supplier_invoice_no as string) ?? ''); setDate(p.purchase_date as string); setDue((p.due_date as string) ?? '');
    setOther(Number(p.other_charges_paise) ? paiseToDecimal(Number(p.other_charges_paise)) : ''); setRoundOff(Number(p.round_off_paise) ? paiseToDecimal(Number(p.round_off_paise)) : ''); setNotes((p.notes as string) ?? '');
    setLines(data.existing.items.map((i) => ({
      key: i.id as string, id: i.id as string, productId: (i.product_id as string | null) ?? null, name: i.name as string, hsn: (i.hsn as string) ?? '', uom: i.uom as string,
      qty: String(Number(i.quantity_milli) / 1000), rate: paiseToDecimal(Number(i.rate_paise)), discount: Number(i.discount_paise) ? paiseToDecimal(Number(i.discount_paise)) : '',
      gst: String(Number(i.gst_rate_bp) / 100), itc: i.itc_status as ItcStatus,
    })));
    setLoaded(true);
  }

  const supplier = useMemo(() => data?.suppliers.find((s) => s.id === supplierId) ?? null, [data, supplierId]);
  const set = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const toInput = (): PurchaseInput => ({
    id, supplierId, supplierInvoiceNo: billNo, purchaseDate: date, dueDate: due || null, notes,
    otherChargesPaise: parseRupeesToPaise(other || '0') ?? 0, roundOffPaise: parseSigned(roundOff),
    items: lines.filter((l) => l.name.trim() || l.qty || l.rate).map((l): PurchaseItemInput => ({
      id: l.id, productId: l.productId, name: l.name, hsn: l.hsn, uom: l.uom, quantityMilli: parseQtyToMilli(l.qty || '0') ?? 0, ratePaise: parseRupeesToPaise(l.rate || '0') ?? 0,
      discountPaise: parseRupeesToPaise(l.discount || '0') ?? 0, taxCategory: l.gst === '0' ? 'exempt' : 'taxable', gstRateBp: Math.round(Number(l.gst) * 100), itcStatus: l.itc,
    })),
  });

  const preview = useMemo(() => {
    try {
      const inp = toInput();
      if (inp.items.length === 0) return { calc: null, supply: null as 'intra' | 'inter' | null, error: null as string | null };
      const r = previewPurchase(inp, supplier as unknown as Plain | null, String(data?.company?.state_code ?? '08'));
      return { calc: r.calc, supply: r.supply, error: null };
    } catch (e) { return { calc: null, supply: null, error: (e as Error).message }; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, other, roundOff, supplier, data]);

  const isFinal = data?.existing?.purchase.status === 'finalized';
  const saveDraft = async () => { if (await run(() => savePurchaseDraft(env, toInput()))) router.back(); };
  const once = useSingleFlight();
  const finalize = () => once(finalizeConfirmed);
  const finalizeConfirmed = async () => {
    const t = preview.calc?.totals.grandTotalPaise ?? 0;
    if (!(await confirm(isFinal ? 'Save changes to this purchase?' : 'Finalize purchase?', `Total ${formatINR(t)}. ${isFinal ? 'Stock is adjusted by the difference and the change is recorded in the history.' : 'You can still edit it later if something changes.'}`, isFinal ? 'Save changes' : 'Finalize'))) return;
    const pid = await run(() => finalizePurchase(env, toInput()));
    if (pid) router.replace({ pathname: '/purchase/[id]', params: { id: pid } });
  };

  const totals = preview.calc?.totals;
  return (
    <Screen footer={<Row>{isFinal ? null : <Button mode="outlined" style={{ flex: 1 }} onPress={saveDraft}>Save draft</Button>}<Button mode="contained" style={{ flex: 1 }} onPress={finalize}>{isFinal ? 'Save changes' : 'Finalize'}</Button></Row>}>
      <Stack.Screen options={{ title: isFinal ? 'Edit purchase' : id ? 'Edit purchase draft' : 'New purchase' }} />
      <SectionCard title="Supplier bill">
        <Button mode="outlined" icon="account-outline" onPress={() => setPickSupplier(true)} contentStyle={{ justifyContent: 'flex-start' }}>
          {supplier ? `${supplier.name}${supplier.gstin ? ` · ${supplier.gstin}` : ''}` : 'Choose supplier *'}
        </Button>
        {supplier?.registration_type === 'unregistered' || supplier?.registration_type === 'composition' ? (
          <HelperText type="info" visible>This supplier cannot charge GST that you can claim. Any tax shown on the bill is not eligible ITC.</HelperText>
        ) : null}
        <Row><View style={{ flex: 1 }}><TextInput mode="outlined" dense label="Supplier's invoice number *" value={billNo} onChangeText={setBillNo} autoCapitalize="characters" /></View><InfoTip topic="supplierInvoiceNo" /></Row>
        <Text style={{ color: colors.muted, ...typo.caption }}>Type it exactly as printed on the supplier&apos;s bill.</Text>
        <DateField label="Purchase / bill date" value={date} onChange={setDate} />
        <DateField label="Payment due date" value={due} onChange={setDue} optional />
        {supplier && !supplier.state_code ? <HelperText type="info" visible>This supplier has no state saved, so tax is split as CGST + SGST. Add their state to get IGST for other-state bills.</HelperText> : null}
        {preview.supply ? <Text style={{ color: colors.muted, ...typo.caption }}>Tax type: {preview.supply === 'inter' ? 'IGST (other state)' : 'CGST + SGST (same state)'}</Text> : null}
      </SectionCard>

      <Text variant="titleSmall" style={{ color: colors.navy, marginBottom: 6 }}>Items</Text>
      {lines.map((l, n) => {
        const r = preview.calc?.lines[lines.filter((x) => x.name.trim() || x.qty || x.rate).indexOf(l)];
        return (
          <Card key={l.key} style={{ marginBottom: spacing.md, gap: 8 }}>
            <Row>
              <Text style={{ fontWeight: '700', flex: 1 }}>Item {n + 1}</Text>
              <Button compact onPress={() => setPickProduct(l.key)}>From products</Button>
              {lines.length > 1 ? <Button compact textColor={colors.red} onPress={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>Remove</Button> : null}
            </Row>
            <TextInput mode="outlined" dense label="Material / item *" value={l.name} onChangeText={(v) => set(l.key, { name: v })} />
            <Row>
              <View style={{ flex: 1 }}><TextInput mode="outlined" dense label="HSN" value={l.hsn} onChangeText={(v) => set(l.key, { hsn: v })} keyboardType="number-pad" /></View>
              <View style={{ flex: 1 }}><TextInput mode="outlined" dense label="Unit" value={l.uom} onChangeText={(v) => set(l.key, { uom: v })} /></View>
            </Row>
            <Row>
              <View style={{ flex: 1 }}><TextInput mode="outlined" dense label="Quantity *" value={l.qty} onChangeText={(v) => set(l.key, { qty: v })} keyboardType="decimal-pad" /></View>
              <View style={{ flex: 1 }}><TextInput mode="outlined" dense label="Rate (₹) *" value={l.rate} onChangeText={(v) => set(l.key, { rate: v })} keyboardType="decimal-pad" /></View>
            </Row>
            <Row>
              <View style={{ flex: 1 }}><TextInput mode="outlined" dense label="Discount (₹)" value={l.discount} onChangeText={(v) => set(l.key, { discount: v })} keyboardType="decimal-pad" /></View>
              <InfoTip topic="purchaseDiscount" />
            </Row>
            <Text style={{ ...typo.caption, color: colors.muted }}>GST rate %</Text>
            <SegmentRow value={l.gst} onChange={(v) => set(l.key, { gst: v })} options={GST_CHOICES.map((g) => ({ value: g, label: `${g}%` }))} />
            {l.gst !== '0' ? (
              <>
                <Row><Text style={{ ...typo.caption, color: colors.muted, flex: 1 }}>Input tax credit on this item</Text><InfoTip topic="itcStatus" /></Row>
                <SegmentRow value={l.itc} onChange={(v) => set(l.key, { itc: v })} options={ITC_OPTIONS} />
              </>
            ) : null}
            {r ? <Row><Text style={{ color: colors.muted, flex: 1 }}>Taxable {formatINR(r.taxablePaise)} · GST {formatINR(r.taxPaise)}</Text><Money paise={r.totalPaise} bold /></Row> : null}
          </Card>
        );
      })}
      <Button icon="plus" mode="outlined" onPress={() => setLines((ls) => [...ls, newLine()])} style={{ marginBottom: spacing.md }}>Add item</Button>

      <SectionCard title="Charges & notes" collapsible initiallyOpen={false}>
        <TextInput mode="outlined" dense label="Freight / other charges (₹)" value={other} onChangeText={setOther} keyboardType="decimal-pad" />
        <Row><View style={{ flex: 1 }}><TextInput mode="outlined" dense label="Round off as on bill (₹, can be negative)" value={roundOff} onChangeText={setRoundOff} keyboardType="numbers-and-punctuation" /></View><InfoTip topic="roundOff" /></Row>
        <TextInput mode="outlined" dense label="Notes" value={notes} onChangeText={setNotes} multiline />
      </SectionCard>

      <Card>
        {preview.error ? <Text style={{ color: colors.red }}>{preview.error}</Text> : totals ? (
          <>
            <KeyValue k="Items total" v={formatINR(totals.grossPaise)} />
            {totals.discountPaise > 0 ? <KeyValue k="Discount" v={`− ${formatINR(totals.discountPaise)}`} /> : null}
            <KeyValue k="Taxable value" v={formatINR(totals.taxablePaise)} />
            {totals.cgstPaise > 0 ? <KeyValue k="CGST" v={formatINR(totals.cgstPaise)} /> : null}
            {totals.sgstPaise > 0 ? <KeyValue k="SGST" v={formatINR(totals.sgstPaise)} /> : null}
            {totals.igstPaise > 0 ? <KeyValue k="IGST" v={formatINR(totals.igstPaise)} /> : null}
            {totals.otherChargesPaise > 0 ? <KeyValue k="Other charges" v={formatINR(totals.otherChargesPaise)} /> : null}
            {totals.roundOffPaise !== 0 ? <KeyValue k="Round off" v={formatINR(totals.roundOffPaise)} /> : null}
            <KeyValue k="Bill total" v={<Money paise={totals.grandTotalPaise} bold />} bold />
            {totals.totalTaxPaise > 0 ? <Text style={{ color: colors.orange, ...typo.caption, marginTop: 8 }}>Recording purchase GST does not automatically make it claimable. Verify eligibility and supplier invoice details with your accountant.</Text> : null}
          </>
        ) : <Text style={{ color: colors.muted }}>Add an item to see the totals.</Text>}
      </Card>

      <PickerModal visible={pickSupplier} onDismiss={() => setPickSupplier(false)} title="Choose supplier"
        items={(data?.suppliers ?? []).map((s) => ({ key: s.id, title: s.name, subtitle: s.gstin ?? s.registration_type }))}
        onSelect={(k) => { setSupplierId(k); setPickSupplier(false); }} emptyHint="No suppliers yet."
        extraAction={{ label: 'New supplier', onPress: () => { setPickSupplier(false); router.push('/supplier-edit'); } }} />
      <PickerModal visible={!!pickProduct} onDismiss={() => setPickProduct(null)} title="Choose product"
        items={(data?.products ?? []).map((p) => ({ key: String(p.id), title: String(p.name), subtitle: [p.hsn, p.uom].filter(Boolean).join(' · ') }))}
        onSelect={(k) => {
          const p = data?.products.find((x) => String(x.id) === k);
          if (p && pickProduct) set(pickProduct, { productId: k, name: String(p.name), hsn: String(p.hsn ?? ''), uom: String(p.uom ?? 'Pcs'), gst: String(Number(p.gst_rate_bp ?? 0) / 100) });
          setPickProduct(null);
        }} emptyHint="No products yet. You can also just type the item name." />
    </Screen>
  );
}

/** Accepts "-0.40" or "0.40"; blank is 0. */
function parseSigned(s: string): number {
  const t = s.trim();
  if (!t) return 0;
  const neg = t.startsWith('-');
  const v = parseRupeesToPaise(neg ? t.slice(1) : t);
  return v === null ? 0 : neg ? -v : v;
}
