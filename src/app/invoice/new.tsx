import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Checkbox, Dialog, Portal, Switch, Text, TextInput } from 'react-native-paper';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Card, Chip, FormText, KeyValue, Loading, Money, Row, Screen, SectionCard, SegmentRow, Button } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { InfoTip } from '@/ui/InfoTip';
import { PickerModal } from '@/ui/PickerModal';
import { CustomerFormFields, emptyCustomer } from '@/ui/CustomerFormFields';
import { colors, radius, spacing, typo } from '@/ui/theme';
import { confirm, todayIso, useAction, useDbQuery, useDiscardGuard, useSingleFlight, useUndoable } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { usePreview } from '@/state/preview';
import { customerSchema, invoiceFormSchema, type CustomerForm, type InvoiceFormValues, type ItemForm } from '@/validation/schemas';
import { formToInput, fullToForm, liveCalc, previewFull } from '@/services/invoiceForm';
import { deleteDraft, getInvoiceFull, issueInvoice, saveDraft, restoreDraft } from '@/services/invoiceService';
import { getBranding, type BrandSizes } from '@/services/branding';
import { getNumberingState, type NumberingState } from '@/services/numbering';
import { saveCustomer } from '@/services/masterData';
import { listCustomers, listProducts, stockLevels } from '@/repos/queries';
import { getOpsSettings } from '@/services/opsSettings';
import { getRow } from '@/db/rowStore';
import { bpToPercent, formatINR, milliToDecimal, paiseToDecimal } from '@/domain/money';
import { buildInvoiceBody, wrapDocument } from '@/export/invoiceHtml';
import { toast, toastError } from '@/ui/toast';

let rowSeq = 0;
const newKey = () => `new-${Date.now()}-${rowSeq++}`;

export default function InvoiceEditor() {
  const { id, customerId } = useLocalSearchParams<{ id?: string; customerId?: string }>();
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const companyId = useSession((s) => s.companyId)!;
  const run = useAction();
  const undoable = useUndoable();
  const setPreview = usePreview((p) => p.set);

  const { data: refs } = useDbQuery(async (db) => ({
    company: await getRow(db, 'companies', companyId),
    customers: await listCustomers(db),
    products: await listProducts(db, '', true),
    ops: await getOpsSettings(db),
    stock: new Map((await stockLevels(db)).map((s) => [s.id, s.remainingMilli])),
  }), [companyId]);

  const blankItem = (uom = 'Pcs', gst = ''): ItemForm => ({ key: newKey(), productId: null, name: '', description: '', hsn: '', uom, quantity: '', rate: '', tax_category: 'taxable', gst_rate: gst, cgst_rate: '', sgst_rate: '' });

  const { control, handleSubmit, reset, setValue, getValues, formState: { isDirty } } = useForm<InvoiceFormValues>({
    resolver: zodResolver(invoiceFormSchema),
    defaultValues: { customerId: customerId ?? null, buyerName: '', buyerAddress: '', buyerIdType: 'none', buyerIdNumber: '', buyerState: '', buyerStateCode: '', buyerPhone: '', buyerEmail: '', buyerPinCode: '',
      invoiceDate: todayIso(), dueDate: '', paymentType: 'cash', challanNo: '', ewayBillNo: '', reverseCharge: false, supplyMode: 'auto', syncInventory: true, items: [], discount: '', otherCharges: '', otherChargesLabel: '', notes: '' },
  });
  const { fields, append, remove, insert } = useFieldArray({ control, name: 'items' });
  const w = useWatch({ control });

  const [ready, setReady] = useState(false);
  /** Editing an invoice that is already issued: it keeps its number and stays issued. */
  const [issuedNo, setIssuedNo] = useState<string | null>(null);
  const [numState, setNumState] = useState<NumberingState | null>(null);
  const [noText, setNoText] = useState('');
  const [noEdited, setNoEdited] = useState(false);
  const [noEditing, setNoEditing] = useState(false);
  const [saveBuyer, setSaveBuyer] = useState(false);
  const [custPicker, setCustPicker] = useState(false);
  const [prodPickerFor, setProdPickerFor] = useState<number | null>(null);
  const [quickAdd, setQuickAdd] = useState(false);
  const [busy, setBusy] = useState(false);
  const initDone = useRef(false);

  // Load draft or initialise defaults once the company is known.
  useEffect(() => {
    if (!refs?.company || initDone.current) return;
    initDone.current = true;
    (async () => {
      const co = refs.company!;
      const uom = (co.default_uom as string) || 'Pcs';
      const gst = co.default_gst_rate_bp != null ? bpToPercent(co.default_gst_rate_bp as number) : '';
      if (id) {
        const full = await getInvoiceFull(env.db, id);
        if (full && full.invoice.status === 'draft') reset(fullToForm(full));
        else if (full && full.invoice.status === 'issued') { reset(fullToForm(full)); setIssuedNo(String(full.invoice.invoice_number ?? '')); }
        else if (full) { router.replace(`/invoice/${id}`); return; }
      } else {
        const c = customerId ? refs.customers.find((x) => x.id === customerId) : undefined;
        reset({
          customerId: c ? (c.id as string) : null, buyerName: (c?.name as string) ?? '', buyerAddress: (c?.address as string) ?? '', buyerIdType: (c?.id_type as InvoiceFormValues['buyerIdType']) ?? 'none',
          buyerIdNumber: (c?.id_number as string) ?? '', buyerState: (c?.state as string) ?? '', buyerStateCode: (c?.state_code as string) ?? '', buyerPhone: (c?.phone as string) ?? '',
          buyerEmail: (c?.email as string) ?? '', buyerPinCode: (c?.pin_code as string) ?? '', invoiceDate: todayIso(), dueDate: '', paymentType: (co.default_payment_type as 'cash' | 'credit') ?? 'cash',
          challanNo: '', ewayBillNo: '', reverseCharge: false, supplyMode: 'auto', syncInventory: refs.ops.linkBilling, items: [blankItem(uom, gst)], discount: '', otherCharges: '', otherChargesLabel: '', notes: '',
        });
      }
      setReady(true);
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refs, id]);

  useEffect(() => {
    if (ready) void getNumberingState(env, companyId, w.invoiceDate || todayIso()).then((s) => { if (s) setNumState(s); });
  }, [ready, w.invoiceDate, env, companyId]);
  const manualMode = numState?.settings.mode === 'manual';
  const suggested = numState?.nextNumber ?? '';
  // Automatic mode: show the suggestion until the user types their own. Manual mode: they must type one.
  const shownNo = noEdited || manualMode ? noText : suggested;
  /** What to send when issuing: empty means "take the next free number inside the transaction". */
  const typedNo = manualMode || noEdited ? noText.trim() : '';

  const companyState = String(refs?.company?.state_code ?? '08');
  const items = useMemo(() => (w.items ?? []) as ItemForm[], [w.items]);
  const calc = useMemo(
    () => liveCalc(items, w.discount ?? '', w.otherCharges ?? '', companyState, w.buyerStateCode ?? '', w.buyerIdType === 'gstin' ? w.buyerIdNumber ?? '' : '', w.supplyMode ?? 'auto'),
    [items, w.discount, w.otherCharges, w.buyerStateCode, w.buyerIdType, w.buyerIdNumber, w.supplyMode, companyState],
  );

  const pickCustomer = (key: string) => {
    const c = refs?.customers.find((x) => x.id === key);
    setCustPicker(false);
    if (!c) return;
    setValue('customerId', c.id as string, { shouldDirty: true });
    setValue('buyerName', c.name as string, { shouldDirty: true }); setValue('buyerAddress', (c.address as string) ?? '', { shouldDirty: true }); setValue('buyerIdType', c.id_type as InvoiceFormValues['buyerIdType'], { shouldDirty: true });
    setValue('buyerIdNumber', (c.id_number as string) ?? '', { shouldDirty: true }); setValue('buyerState', (c.state as string) ?? '', { shouldDirty: true }); setValue('buyerStateCode', (c.state_code as string) ?? '', { shouldDirty: true });
    setValue('buyerPhone', (c.phone as string) ?? '', { shouldDirty: true }); setValue('buyerEmail', (c.email as string) ?? '', { shouldDirty: true }); setValue('buyerPinCode', (c.pin_code as string) ?? '', { shouldDirty: true });
  };

  const pickProduct = (key: string) => {
    const idx = prodPickerFor; setProdPickerFor(null);
    const p = refs?.products.find((x) => x.id === key);
    if (idx == null || !p) return;
    setValue(`items.${idx}.productId`, p.id as string, { shouldDirty: true }); setValue(`items.${idx}.name`, p.name as string, { shouldDirty: true }); setValue(`items.${idx}.description`, (p.description as string) ?? '', { shouldDirty: true });
    setValue(`items.${idx}.hsn`, (p.hsn as string) ?? '', { shouldDirty: true }); setValue(`items.${idx}.uom`, p.uom as string, { shouldDirty: true }); setValue(`items.${idx}.rate`, paiseToDecimal(p.default_rate_paise as number), { shouldDirty: true });
    setValue(`items.${idx}.tax_category`, p.tax_category as ItemForm['tax_category'], { shouldDirty: true }); setValue(`items.${idx}.gst_rate`, bpToPercent(p.gst_rate_bp as number), { shouldDirty: true });
  };

  const quick = useForm<CustomerForm>({ resolver: zodResolver(customerSchema), defaultValues: emptyCustomer });
  const submitQuick = quick.handleSubmit(async (v) => {
    const c = await run(() => saveCustomer(env, v));
    if (c) { setQuickAdd(false); quick.reset(emptyCustomer); setValue('customerId', c.id as string); setValue('buyerName', v.name); setValue('buyerAddress', v.address ?? ''); setValue('buyerIdType', v.id_type);
      setValue('buyerIdNumber', v.id_number ?? ''); setValue('buyerState', (c.state as string) ?? ''); setValue('buyerStateCode', (c.state_code as string) ?? ''); setValue('buyerPhone', v.phone ?? ''); setValue('buyerEmail', v.email ?? ''); setValue('buyerPinCode', v.pin_code ?? ''); }
  });

  const maybeSaveBuyer = async (v: InvoiceFormValues): Promise<string | null> => {
    if (v.customerId || !saveBuyer) return v.customerId;
    const parsed = customerSchema.safeParse({ name: v.buyerName, id_type: v.buyerIdType, id_number: v.buyerIdNumber, address: v.buyerAddress, state: v.buyerState, state_code: v.buyerStateCode, pin_code: v.buyerPinCode, phone: v.buyerPhone, email: v.buyerEmail, notes: '' });
    if (!parsed.success) throw new Error(`Cannot save buyer to customers: ${parsed.error.issues[0]?.message}`);
    return (await saveCustomer(env, parsed.data)).id as string;
  };

  const allowLeave = useDiscardGuard(isDirty);
  const onDraft = async () => {
    const v = getValues();
    if (!v.buyerName?.trim()) { toast('Enter at least the buyer name to save a draft.', { tone: 'error' }); return; }
    setBusy(true);
    try {
      const cid = await maybeSaveBuyer(v);
      const kept = { ...v, customerId: cid, items: v.items.filter((it) => it.name.trim() || it.quantity.trim()) };
      const savedId = await run(() => saveDraft(env, formToInput(kept as InvoiceFormValues, companyId, id)));
      if (savedId) { allowLeave(); router.back(); }
    } catch (e) { toastError('Could not save draft', (e as Error).message); } finally { setBusy(false); }
  };

  const onDelete = async () => {
    if (!id) return;
    if (await undoable(() => deleteDraft(env, id), () => restoreDraft(env, id), 'Draft deleted')) { allowLeave(); router.back(); }
  };

  const onPreview = handleSubmit(async (v) => {
    const co = refs?.company; if (!co) return;
    const full = previewFull(formToInput(v, companyId, id), co, shownNo || suggested || 'PREVIEW');
    const build = (b: BrandSizes) => wrapDocument([buildInvoiceBody(full, 'original', { logoData: co.logo_data as string, signatureData: co.signature_data as string, ...b })]);
    setPreview(build(await getBranding(env.db)), 'Invoice preview', build);
    router.push('/preview');
  }, () => toast('Fix the highlighted fields first. The preview needs a complete invoice.', { tone: 'error' }));

  const once = useSingleFlight();
  const onIssue = handleSubmit((v) => once(() => issueConfirmed(v)), () => toast('Please fix the highlighted fields. Some required details are missing or invalid.', { tone: 'error' }));
  const issueConfirmed = async (v: InvoiceFormValues) => {
    const ok = await confirm('Issue this invoice?', issuedNo != null ? `${v.buyerName}\nNew total ${formatINR(calc.totals.grandTotalPaise)}\n\nThe invoice keeps its number ${issuedNo}. Stock is adjusted by the difference and the change is recorded in the history.` : `${v.buyerName}\nTotal ${formatINR(calc.totals.grandTotalPaise)}\n\nThe invoice number is fixed once issued. You can still edit the invoice later if something changes.`, issuedNo != null ? 'Save changes' : 'Issue invoice');
    if (!ok) return;
    setBusy(true);
    try {
      const cid = await maybeSaveBuyer(v);
      const issuedId = await run(() => issueInvoice(env, { ...formToInput({ ...v, customerId: cid }, companyId, id), invoiceNumber: typedNo }));
      if (issuedId) { allowLeave(); if (issuedNo != null) router.back(); else router.replace(`/invoice/${issuedId}`); }
    } catch (e) { toastError('Could not issue invoice', (e as Error).message); } finally { setBusy(false); }
  };

  if (!ready || !refs?.company) return <Screen><Loading /></Screen>;
  const forced = (w.supplyMode ?? 'auto') !== 'auto';
  const supplyLabel = calc.supply === 'intra' ? `${forced ? 'Chosen' : 'Same state'}: CGST + SGST` : `${forced ? 'Chosen' : 'Other state'}: IGST`;

  return (
    <Screen
      footer={
        <View style={{ gap: 8 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ color: colors.muted }}>Grand total</Text><Money paise={calc.totals.grandTotalPaise} bold size={20} />
          </Row>
          <Row>
            {issuedNo == null ? <Button mode="outlined" onPress={onDraft} disabled={busy} style={{ flex: 1 }}>Save draft</Button> : null}
            <Button mode="outlined" onPress={() => void onPreview()} disabled={busy} style={{ flex: 1 }}>Preview</Button>
            <Button mode="contained" onPress={() => void onIssue()} loading={busy} disabled={busy} style={{ flex: 1.2 }}>{issuedNo != null ? 'Save changes' : 'Issue'}</Button>
          </Row>
        </View>
      }>
      <Stack.Screen options={{ title: issuedNo != null ? `Edit invoice ${issuedNo}` : id ? 'Edit draft' : 'New invoice' }} />

      <SectionCard title="Buyer" right={<Button compact onPress={() => setCustPicker(true)}>Select saved</Button>}>
        <FormText control={control} name="buyerName" label="Customer / Buyer name *" autoCapitalize="words" onChangeExtra={() => w.customerId && setValue('customerId', null)} />
        <Text style={{ color: colors.muted, ...typo.caption }}>Buyer identification (not required for every buyer)</Text>
        <Controller control={control} name="buyerIdType" render={({ field }) => (
          <SegmentRow value={field.value} onChange={field.onChange} options={[{ value: 'none', label: 'No ID' }, { value: 'gstin', label: 'GSTIN' }, { value: 'aadhaar', label: 'Aadhaar' }]} />
        )} />
        {w.buyerIdType !== 'none' ? <FormText control={control} name="buyerIdNumber" label={w.buyerIdType === 'gstin' ? 'GSTIN' : 'Aadhaar number'} autoCapitalize="characters" /> : null}
        <FormText control={control} name="buyerAddress" label="Address" multiline />
        <Row>
          <View style={{ flex: 2 }}><FormText control={control} name="buyerState" label="State" autoCapitalize="words" /></View>
          <View style={{ flex: 1 }}><FormText control={control} name="buyerStateCode" label="Code" keyboardType="number-pad" maxLength={2} /></View>
        </Row>
        <FormText control={control} name="buyerPhone" label="Mobile" keyboardType="phone-pad" />
        {!w.customerId ? (
          <Row><Checkbox status={saveBuyer ? 'checked' : 'unchecked'} onPress={() => setSaveBuyer(!saveBuyer)} /><Text onPress={() => setSaveBuyer(!saveBuyer)} style={{ flex: 1 }}>Save this buyer to customers for next time</Text></Row>
        ) : <Chip label="Saved customer" tone="blue" />}
        <Button compact onPress={() => setQuickAdd(true)} style={{ alignSelf: 'flex-start' }}>+ Create new customer</Button>
      </SectionCard>

      <SectionCard title="Invoice details">
        {issuedNo != null ? (
          <View style={{ gap: 4 }}>
            <Text style={{ fontWeight: '600' }}>Invoice number</Text>
            <Text variant="headlineSmall" style={{ color: colors.navy, fontWeight: '700' }}>{issuedNo}</Text>
            <Text style={{ color: colors.muted, ...typo.caption }}>The number stays the same when you edit an issued invoice.</Text>
          </View>
        ) : (
        <View style={{ gap: 4 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}><Text style={{ fontWeight: '600' }}>Invoice number</Text><InfoTip topic="invoiceNumber" /></View>
            {!noEditing && !manualMode ? <Button compact onPress={() => { setNoText(shownNo); setNoEditing(true); }}>Edit</Button> : null}
          </Row>
          {noEditing || manualMode ? (
            <TextInput mode="outlined" dense value={noText} onChangeText={(x) => { setNoText(x); setNoEdited(true); }} autoCapitalize="characters" maxLength={16}
              placeholder={manualMode && suggested ? `Next free: ${suggested}` : undefined} autoFocus={noEditing} />
          ) : (
            <Text variant="headlineSmall" style={{ color: colors.navy, fontWeight: '700' }}>{shownNo || '…'}</Text>
          )}
          <Text style={{ color: colors.muted, ...typo.caption }}>
            {manualMode ? 'Type the number for this invoice. It must not be used by another invoice.' : noEdited ? 'Custom number. It must not be used by another invoice; later invoices continue after the highest number.' : 'Automatically suggested from your last issued invoice. You can change it before issuing.'}
          </Text>
          {noEdited && !manualMode ? <Button compact onPress={() => { setNoEdited(false); setNoEditing(false); setNoText(''); }} style={{ alignSelf: 'flex-start' }}>Use suggested ({suggested})</Button> : null}
        </View>
        )}
        <Controller control={control} name="invoiceDate" render={({ field, fieldState }) => <DateField label="Invoice date *" value={field.value} onChange={field.onChange} error={fieldState.error?.message} />} />
        <Text style={{ color: colors.muted, ...typo.caption }}>GST type · {supplyLabel}</Text>
        <Controller control={control} name="supplyMode" render={({ field }) => (
          <SegmentRow value={field.value ?? 'auto'} onChange={field.onChange} options={[{ value: 'auto', label: 'Auto (by state)' }, { value: 'intra', label: 'CGST + SGST' }, { value: 'inter', label: 'IGST' }]} />
        )} />
        <Controller control={control} name="paymentType" render={({ field }) => <SegmentRow value={field.value} onChange={field.onChange} options={[{ value: 'cash', label: 'Cash' }, { value: 'credit', label: 'Credit' }]} />} />
        {w.paymentType === 'credit' ? <Controller control={control} name="dueDate" render={({ field, fieldState }) => <DateField label="Due date (optional)" optional value={field.value ?? ''} onChange={field.onChange} error={fieldState.error?.message} />} /> : null}
      </SectionCard>

      <SectionCard title="More details (optional)" collapsible initiallyOpen={!!(w.challanNo || w.ewayBillNo || w.notes || w.reverseCharge)}>
        <FormText control={control} name="challanNo" label="Challan number" />
        <FormText control={control} name="ewayBillNo" label="E-Way Bill number" />
        <Controller control={control} name="reverseCharge" render={({ field }) => (
          <Row style={{ justifyContent: 'space-between' }}><Text style={{ flex: 1 }}>GST payable on reverse charge</Text><Switch value={field.value} onValueChange={field.onChange} /></Row>
        )} />
        <FormText control={control} name="notes" label="Notes" multiline />
      </SectionCard>

      <SectionCard title="Inventory">
        <Controller control={control} name="syncInventory" render={({ field }) => (
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <Text style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700' }}>Sync with inventory</Text>{'\n'}
              <Text style={{ color: colors.muted, ...typo.caption }}>{field.value ?? true ? 'When issued, the quantities are taken out of stock (stock-tracked products only).' : 'Stock stays as it is. The bill is issued without changing inventory.'}</Text>
            </Text>
            <Switch value={field.value ?? true} onValueChange={field.onChange} />
          </Row>
        )} />
      </SectionCard>

      <Text variant="titleSmall" style={{ color: colors.navy, marginBottom: 6 }}>Items</Text>
      {fields.map((f, idx) => {
        const line = calc.lines[idx];
        const it = items[idx];
        return (
          <Card key={f.id} style={{ marginBottom: spacing.md }}>
            <Row style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <Text style={{ fontWeight: '700', color: colors.navy }}>Item {idx + 1}</Text>
              <Row>
                <Button compact onPress={() => setProdPickerFor(idx)}>Catalogue</Button>
                <Button compact onPress={() => it && insert(idx + 1, { ...it, key: newKey(), productId: it.productId })}>Duplicate</Button>
                <Button compact textColor={colors.red} onPress={() => (fields.length > 1 ? remove(idx) : toast('At least one item is needed.', { tone: 'info' }))}>Delete</Button>
              </Row>
            </Row>
            <View style={{ gap: 4 }}>
              <FormText control={control} name={`items.${idx}.name`} label="Product / description of goods *" autoCapitalize="words" />
              <FormText control={control} name={`items.${idx}.description`} label="Extra description (optional)" />
              <Row>
                <View style={{ flex: 1 }}><FormText control={control} name={`items.${idx}.hsn`} label="HSN / ACS" keyboardType="number-pad" /></View>
                <View style={{ flex: 1 }}><FormText control={control} name={`items.${idx}.uom`} label="UOM" /></View>
              </Row>
              <Row>
                <View style={{ flex: 1 }}><FormText control={control} name={`items.${idx}.quantity`} label="Quantity *" keyboardType="decimal-pad" /></View>
                <View style={{ flex: 1 }}><FormText control={control} name={`items.${idx}.rate`} label="Rate ₹ *" keyboardType="decimal-pad" /></View>
              </Row>
              <Controller control={control} name={`items.${idx}.tax_category`} render={({ field }) => (
                <SegmentRow value={field.value} onChange={field.onChange} options={[{ value: 'taxable', label: 'Taxable' }, { value: 'zero_rated', label: 'Zero rated' }, { value: 'exempt', label: 'Exempt' }]} />
              )} />
              {it?.tax_category === 'taxable' ? <FormText control={control} name={`items.${idx}.gst_rate`} label="GST % *  (set per product)" keyboardType="decimal-pad" /> : null}
              {it?.tax_category === 'taxable' && calc.supply === 'intra' ? (
                <>
                  <Row>
                    <View style={{ flex: 1 }}><FormText control={control} name={`items.${idx}.cgst_rate`} label="CGST % (optional)" keyboardType="decimal-pad" /></View>
                    <View style={{ flex: 1 }}><FormText control={control} name={`items.${idx}.sgst_rate`} label="SGST % (optional)" keyboardType="decimal-pad" /></View>
                  </Row>
                  <Text style={{ color: colors.muted, ...typo.caption }}>Leave blank for an equal split of the GST %. Fill one and the other takes the rest; fill both to set them yourself.</Text>
                </>
              ) : null}
            </View>
            {line ? (
              <View style={{ marginTop: 8, backgroundColor: colors.bg, borderRadius: radius.sm, padding: spacing.sm }}>
                <KeyValue k="Taxable amount" v={formatINR(line.taxablePaise)} />
                {calc.supply === 'intra'
                  ? <><KeyValue k={`CGST @ ${bpToPercent(line.cgstBp)}%`} v={formatINR(line.cgstPaise)} /><KeyValue k={`SGST @ ${bpToPercent(line.sgstBp)}%`} v={formatINR(line.sgstPaise)} /></>
                  : <KeyValue k={`IGST @ ${bpToPercent(line.igstBp)}%`} v={formatINR(line.igstPaise)} />}
                <KeyValue k="Line total" v={formatINR(line.totalPaise)} bold />
              </View>
            ) : null}
          </Card>
        );
      })}
      <Button mode="outlined" icon="plus" onPress={() => append(blankItem(String(refs.company!.default_uom ?? 'Pcs'), refs.company!.default_gst_rate_bp != null ? bpToPercent(refs.company!.default_gst_rate_bp as number) : ''))} style={{ marginBottom: spacing.md }}>Add item</Button>

      <SectionCard title="Discount & charges">
        <FormText control={control} name="discount" label="Discount ₹ (reduces taxable value)" keyboardType="decimal-pad" />
        <FormText control={control} name="otherCharges" label="Other charges ₹ (freight, loading… not taxed)" keyboardType="decimal-pad" />
        <FormText control={control} name="otherChargesLabel" label="Charge label (e.g. Freight)" />
      </SectionCard>

      {id && issuedNo == null ? <Button mode="outlined" icon="delete-outline" textColor={colors.red} onPress={() => void onDelete()} disabled={busy} style={{ marginBottom: spacing.md }}>Delete this draft</Button> : null}

      <SectionCard title="Summary">
        <Chip label={supplyLabel} tone="blue" />
        {calc.warnings.map((m) => <Text key={m} style={{ color: colors.orange, ...typo.caption }}>{m}</Text>)}
        <KeyValue k="Total quantity" v={milliToDecimal(calc.totals.totalQuantityMilli) || '0'} />
        <KeyValue k="Total taxable amount" v={formatINR(calc.totals.taxablePaise)} />
        {calc.totals.discountPaise > 0 ? <KeyValue k="Discount (already deducted)" v={`− ${formatINR(calc.totals.discountPaise)}`} /> : null}
        {calc.supply === 'intra'
          ? <><KeyValue k="Total CGST" v={formatINR(calc.totals.cgstPaise)} /><KeyValue k="Total SGST" v={formatINR(calc.totals.sgstPaise)} /></>
          : <KeyValue k="Total IGST" v={formatINR(calc.totals.igstPaise)} />}
        {calc.totals.otherChargesPaise > 0 ? <KeyValue k="Other charges" v={formatINR(calc.totals.otherChargesPaise)} /> : null}
        <KeyValue k="Round off" v={`${calc.totals.roundOffPaise < 0 ? '− ' : ''}${formatINR(Math.abs(calc.totals.roundOffPaise))}`} />
        <KeyValue k="Grand total" v={formatINR(calc.totals.grandTotalPaise)} bold />
      </SectionCard>

      <PickerModal visible={custPicker} onDismiss={() => setCustPicker(false)} title="Select customer" onSelect={pickCustomer}
        items={(refs.customers ?? []).map((c) => ({ key: c.id as string, title: c.name as string, subtitle: [c.phone, c.id_number].filter(Boolean).join(' · ') }))}
        emptyHint="No saved customers yet." extraAction={{ label: '+ New customer', onPress: () => { setCustPicker(false); setQuickAdd(true); } }} />
      <PickerModal visible={prodPickerFor !== null} onDismiss={() => setProdPickerFor(null)} title="Select product" onSelect={pickProduct}
        items={(refs.products ?? []).map((p) => ({ key: p.id as string, title: p.name as string, subtitle: `${formatINR(p.default_rate_paise as number)} / ${p.uom as string} · ${p.tax_category === 'taxable' ? `GST ${bpToPercent(p.gst_rate_bp as number)}%` : p.tax_category}${refs.stock.has(p.id as string) ? ` · In stock ${milliToDecimal(refs.stock.get(p.id as string)!) || '0'}` : ''}` }))}
        emptyHint="No products in the catalogue. Add items manually, or add products in the Products tab." />

      <Portal>
        <Dialog visible={quickAdd} onDismiss={() => setQuickAdd(false)} style={{ maxHeight: '90%' }}>
          <Dialog.Title>New customer</Dialog.Title>
          <Dialog.ScrollArea style={{ paddingHorizontal: 16 }}><View style={{ paddingVertical: 8 }}><CustomerFormFields control={quick.control} /></View></Dialog.ScrollArea>
          <Dialog.Actions><Button onPress={() => setQuickAdd(false)}>Cancel</Button><Button mode="contained" onPress={() => void submitQuick()}>Save & use</Button></Dialog.Actions>
        </Dialog>
      </Portal>
    </Screen>
  );
}

