import React, { useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Dialog, Portal, Text, TextInput } from 'react-native-paper';
import { Card, Chip, KeyValue, Loading, Money, Row, Screen, SectionCard, SegmentRow, statusTone, Button, EmptyState } from '@/ui/components';
import { DateField } from '@/ui/DateField';
import { InfoTip } from '@/ui/InfoTip';
import { colors, spacing, typo } from '@/ui/theme';
import { dmy, todayIso, useAction, useDbQuery, useUndoable } from '@/ui/hooks';
import { useSession } from '@/state/session';
import { formatINR, parseQtyToMilli, parseRupeesToPaise } from '@/domain/money';
import { ITC_LABELS, type ItcStatus } from '@/domain/purchaseCalc';
import { cancelPurchase, deletePurchaseDraft, getPurchaseFull, purchaseBalance, recordPurchasePayment, recordPurchaseReturn, setItcClaim, setItemItc, setReconciliation, voidPurchasePayment, restorePurchaseDraft } from '@/services/purchaseService';

const METHODS = ['Cash', 'UPI', 'Bank transfer', 'Cheque'];
const ITC_OPTIONS = (['pending', 'eligible', 'ineligible'] as ItcStatus[]).map((v) => ({ value: v, label: ITC_LABELS[v] }));
const itcTone = (s: string) => (s === 'eligible' ? 'green' : s === 'ineligible' ? 'red' : s === 'pending' ? 'orange' : 'gray') as 'green' | 'red' | 'orange' | 'gray';
type Dlg = null | 'pay' | 'return' | 'cancel' | { itcItem: string; status: ItcStatus; reason: string } | 'claim' | { void: string };

export default function PurchaseDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const run = useAction();
  const undoable = useUndoable();
  const { data, loading, reload } = useDbQuery(async (db) => {
    const full = await getPurchaseFull(db, id);
    return full ? { full, bal: await purchaseBalance(db, id, todayIso()) } : null;
  }, [id]);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('Cash');
  const [ref, setRef] = useState('');
  const [date, setDate] = useState(todayIso());
  const [text, setText] = useState('');
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [cn, setCn] = useState('');
  const [period, setPeriod] = useState(todayIso().slice(0, 7));

  if (!data) return <Screen>{loading ? <Loading /> : <EmptyState title="Not found" hint="This record may have been deleted." />}</Screen>;
  const { full, bal } = data;
  const p = full.purchase;
  const finalized = p.status === 'finalized';
  const close = () => { setDlg(null); setAmount(''); setRef(''); setText(''); setQtys({}); setCn(''); reload(); };
  const act = async (fn: () => Promise<unknown>) => { if ((await run(async () => { await fn(); return true; })) ) close(); };

  return (
    <Screen>
      <Stack.Screen options={{ title: `Bill ${(p.supplier_invoice_no as string) || '(draft)'}` }} />
      <Card style={{ marginBottom: spacing.md }}>
        <Row>
          <View style={{ flex: 1 }}>
            <Text style={{ ...typo.headline, fontWeight: '700' }}>{p.supplier_name as string}</Text>
            <Text style={{ color: colors.muted }}>{[p.supplier_gstin, `Dated ${dmy(p.purchase_date as string)}`, p.due_date ? `Due ${dmy(p.due_date as string)}` : null].filter(Boolean).join(' · ')}</Text>
          </View>
          <Chip label={String(p.status).replace(/^./, (c) => c.toUpperCase())} tone={statusTone(p.status as string === 'finalized' ? 'issued' : (p.status as string))} />
        </Row>
        <View style={{ marginTop: 8 }}>
          <KeyValue k="Taxable value" v={formatINR(Number(p.taxable_paise))} />
          {Number(p.cgst_paise) > 0 ? <KeyValue k="CGST" v={formatINR(Number(p.cgst_paise))} /> : null}
          {Number(p.sgst_paise) > 0 ? <KeyValue k="SGST" v={formatINR(Number(p.sgst_paise))} /> : null}
          {Number(p.igst_paise) > 0 ? <KeyValue k="IGST" v={formatINR(Number(p.igst_paise))} /> : null}
          {Number(p.other_charges_paise) > 0 ? <KeyValue k="Other charges" v={formatINR(Number(p.other_charges_paise))} /> : null}
          {Number(p.round_off_paise) !== 0 ? <KeyValue k="Round off" v={formatINR(Number(p.round_off_paise))} /> : null}
          <KeyValue k="Bill total" v={<Money paise={Number(p.grand_total_paise)} bold />} bold />
          {finalized ? (<>
            <KeyValue k="Paid" v={formatINR(bal.paidPaise)} />
            {bal.returnedPaise > 0 ? <KeyValue k="Returned (credit notes)" v={formatINR(bal.returnedPaise)} /> : null}
            <KeyValue k={bal.status === 'overdue' ? 'Payable (overdue)' : 'Payable'} v={<Money paise={bal.outstandingPaise} bold color={bal.outstandingPaise > 0 ? colors.red : colors.green} />} bold />
            {bal.overpaidPaise > 0 ? <Text style={{ color: colors.orange, ...typo.caption }}>Supplier holds {formatINR(bal.overpaidPaise)} credit because of a return after payment.</Text> : null}
          </>) : null}
        </View>
      </Card>

      {p.status === 'draft' ? (
        <Row style={{ marginBottom: spacing.md }}>
          <Button mode="contained" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/purchase-edit', params: { id } })}>Edit draft</Button>
          <Button textColor={colors.red} onPress={async () => { if (await undoable(() => deletePurchaseDraft(env, id), () => restorePurchaseDraft(env, id), 'Draft deleted')) router.back(); }}>Delete</Button>
        </Row>
      ) : null}
      {finalized ? (
        <Row style={{ marginBottom: spacing.md, flexWrap: 'wrap' }}>
          <Button mode="contained" icon="cash-plus" disabled={bal.outstandingPaise <= 0} onPress={() => { setAmount((bal.outstandingPaise / 100).toFixed(2)); setDlg('pay'); }}>Record payment</Button>
          <Button mode="outlined" icon="pencil" onPress={() => router.push({ pathname: '/purchase-edit', params: { id } })}>Edit</Button>
          <Button mode="outlined" icon="keyboard-return" onPress={() => setDlg('return')}>Return</Button>
          <Button textColor={colors.red} onPress={() => setDlg('cancel')}>Cancel bill</Button>
        </Row>
      ) : null}
      {p.status === 'cancelled' ? <Card style={{ marginBottom: spacing.md }}><Text style={{ color: colors.red }}>Cancelled: {p.cancel_reason as string}</Text></Card> : null}

      <SectionCard title="Items & input tax credit" right={<InfoTip topic="itcStatus" />}>
        {full.items.map((i) => {
          const tax = Number(i.cgst_paise) + Number(i.sgst_paise) + Number(i.igst_paise);
          return (
            <View key={i.id as string} style={{ borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 8 }}>
              <Row>
                <Text style={{ flex: 1, fontWeight: '600' }}>{i.name as string}</Text>
                <Money paise={Number(i.line_total_paise)} />
              </Row>
              <Text style={{ color: colors.muted, ...typo.caption }}>
                {Number(i.quantity_milli) / 1000} {i.uom as string} × {formatINR(Number(i.rate_paise))}{Number(i.discount_paise) ? ` − ${formatINR(Number(i.discount_paise))} discount` : ''} · GST {formatINR(tax)}
              </Text>
              <Row style={{ marginTop: 4 }}>
                <Chip label={`ITC: ${ITC_LABELS[i.itc_status as ItcStatus]}`} tone={itcTone(i.itc_status as string)} />
                {p.status !== 'cancelled' && tax > 0 ? <Button compact onPress={() => { setText((i.itc_reason as string) ?? ''); setDlg({ itcItem: i.id as string, status: i.itc_status as ItcStatus, reason: '' }); }}>Change</Button> : null}
              </Row>
              {i.itc_reason ? <Text style={{ color: colors.muted, ...typo.caption }}>Reason: {i.itc_reason as string}</Text> : null}
            </View>
          );
        })}
        <Text style={{ color: colors.orange, ...typo.caption }}>Recording purchase GST does not automatically make it claimable. Verify eligibility and supplier invoice details with your accountant.</Text>
      </SectionCard>

      {finalized ? (
        <SectionCard title="ITC tracking" collapsible initiallyOpen={false}>
          <KeyValue k="Eligible" v={formatINR(Number(p.itc_eligible_paise))} />
          <KeyValue k="Ineligible" v={formatINR(Number(p.itc_ineligible_paise))} />
          <KeyValue k="Pending verification" v={formatINR(Number(p.itc_pending_paise))} />
          <KeyValue k="Claim status" v={p.itc_claim_status === 'claimed' ? `Claimed in ${p.itc_claim_period as string}` : 'Not claimed'} />
          <Button mode="outlined" onPress={() => (p.itc_claim_status === 'claimed' ? act(() => setItcClaim(env, id, { status: 'not_claimed' })) : setDlg('claim'))}>
            {p.itc_claim_status === 'claimed' ? 'Mark as not claimed' : 'Mark eligible ITC as claimed'}
          </Button>
          <Text style={{ ...typo.caption, color: colors.muted }}>Matching with the supplier&apos;s filed return (your own check)</Text>
          <SegmentRow value={p.reconciliation_status as 'unreconciled' | 'matched' | 'mismatch'} onChange={(v) => run(() => setReconciliation(env, id, v)).then(reload)}
            options={[{ value: 'unreconciled', label: 'Not checked' }, { value: 'matched', label: 'Matched' }, { value: 'mismatch', label: 'Mismatch' }]} />
        </SectionCard>
      ) : null}

      {full.payments.length > 0 ? (
        <SectionCard title="Payments made">
          {full.payments.map((x) => (
            <Row key={x.id as string}>
              <View style={{ flex: 1 }}><Text>{dmy(x.payment_date as string)} · {x.method as string}</Text>{x.reference ? <Text style={{ color: colors.muted, ...typo.caption }}>{x.reference as string}</Text> : null}</View>
              <Money paise={Number(x.amount_paise)} />
              <Button compact textColor={colors.red} onPress={() => { setText(''); setDlg({ void: x.id as string }); }}>Void</Button>
            </Row>
          ))}
        </SectionCard>
      ) : null}
      {full.returns.length > 0 ? (
        <SectionCard title="Returns & credit notes">
          {full.returns.map((x) => <KeyValue key={x.id as string} k={`${dmy(x.return_date as string)}${x.credit_note_no ? ` · ${x.credit_note_no as string}` : ''}`} v={formatINR(Number(x.total_paise))} />)}
        </SectionCard>
      ) : null}
      <SectionCard title="History" collapsible initiallyOpen={false}>
        {full.audit.map((a) => <Text key={a.id as string} style={{ ...typo.caption }}>{dmy(String(a.created_at).slice(0, 10))} · {String(a.action).replace(/_/g, ' ')}</Text>)}
      </SectionCard>

      <Portal>
        <Dialog visible={dlg === 'pay'} onDismiss={close}>
          <Dialog.Title>Record payment</Dialog.Title>
          <Dialog.Content style={{ gap: 8 }}>
            <TextInput mode="outlined" dense label="Amount (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
            <DateField label="Payment date" value={date} onChange={setDate} />
            <SegmentRow value={method} onChange={setMethod} options={METHODS.map((m) => ({ value: m, label: m }))} />
            <TextInput mode="outlined" dense label="Reference / UTR / cheque no." value={ref} onChangeText={setRef} />
          </Dialog.Content>
          <Dialog.Actions><Button onPress={close}>Cancel</Button><Button onPress={() => act(() => recordPurchasePayment(env, { purchaseId: id, amountPaise: parseRupeesToPaise(amount) ?? 0, date, method, reference: ref }))}>Save</Button></Dialog.Actions>
        </Dialog>
        <Dialog visible={dlg === 'return'} onDismiss={close}>
          <Dialog.Title>Return goods to supplier</Dialog.Title>
          <Dialog.Content style={{ gap: 8 }}>
            {full.items.map((i) => <TextInput key={i.id as string} mode="outlined" dense label={`${i.name as string} (bought ${Number(i.quantity_milli) / 1000})`} value={qtys[i.id as string] ?? ''} onChangeText={(v) => setQtys((q) => ({ ...q, [i.id as string]: v }))} keyboardType="decimal-pad" />)}
            <DateField label="Return date" value={date} onChange={setDate} />
            <TextInput mode="outlined" dense label="Credit note number (optional)" value={cn} onChangeText={setCn} />
            <TextInput mode="outlined" dense label="Reason" value={text} onChangeText={setText} />
          </Dialog.Content>
          <Dialog.Actions><Button onPress={close}>Cancel</Button><Button onPress={() => act(() => recordPurchaseReturn(env, { purchaseId: id, date, creditNoteNo: cn, reason: text, lines: Object.entries(qtys).map(([itemId, q]) => ({ itemId, quantityMilli: parseQtyToMilli(q || '0') ?? 0 })) }))}>Save return</Button></Dialog.Actions>
        </Dialog>
        <Dialog visible={dlg === 'cancel'} onDismiss={close}>
          <Dialog.Title>Cancel this bill?</Dialog.Title>
          <Dialog.Content><Text style={{ marginBottom: 8 }}>The bill stays in your records as cancelled and any stock added by it is reversed.</Text><TextInput mode="outlined" dense label="Reason *" value={text} onChangeText={setText} /></Dialog.Content>
          <Dialog.Actions><Button onPress={close}>Keep bill</Button><Button textColor={colors.red} onPress={() => act(() => cancelPurchase(env, id, text))}>Cancel bill</Button></Dialog.Actions>
        </Dialog>
        <Dialog visible={dlg === 'claim'} onDismiss={close}>
          <Dialog.Title>Mark as claimed</Dialog.Title>
          <Dialog.Content><TextInput mode="outlined" dense label="Return month (YYYY-MM)" value={period} onChangeText={setPeriod} /><Text style={{ ...typo.caption, color: colors.muted, marginTop: 6 }}>This only records your own note. SaiBiz does not file anything with the GST portal.</Text></Dialog.Content>
          <Dialog.Actions><Button onPress={close}>Cancel</Button><Button onPress={() => act(() => setItcClaim(env, id, { status: 'claimed', period }))}>Save</Button></Dialog.Actions>
        </Dialog>
        <Dialog visible={!!dlg && typeof dlg === 'object' && 'void' in dlg} onDismiss={close}>
          <Dialog.Title>Void this payment?</Dialog.Title>
          <Dialog.Content><TextInput mode="outlined" dense label="Reason *" value={text} onChangeText={setText} /></Dialog.Content>
          <Dialog.Actions><Button onPress={close}>Keep</Button><Button textColor={colors.red} onPress={() => dlg && typeof dlg === 'object' && 'void' in dlg && act(() => voidPurchasePayment(env, dlg.void, text))}>Void</Button></Dialog.Actions>
        </Dialog>
        <ItcDialog dlg={dlg} text={text} setText={setText} setDlg={setDlg} close={close} onSave={(item, st, why) => act(() => setItemItc(env, item, st, why))} />
      </Portal>
    </Screen>
  );
}

function ItcDialog({ dlg, text, setText, setDlg, close, onSave }: { dlg: Dlg; text: string; setText: (s: string) => void; setDlg: (d: Dlg) => void; close: () => void; onSave: (item: string, st: ItcStatus, why: string) => void }) {
  const open = !!dlg && typeof dlg === 'object' && 'itcItem' in dlg;
  const d = open ? (dlg as { itcItem: string; status: ItcStatus; reason: string }) : null;
  return (
    <Dialog visible={open} onDismiss={close}>
      <Dialog.Title>Input tax credit</Dialog.Title>
      <Dialog.Content style={{ gap: 8 }}>
        {d ? <SegmentRow value={d.status} onChange={(v) => setDlg({ ...d, status: v })} options={ITC_OPTIONS} /> : null}
        <TextInput mode="outlined" dense label={d?.status === 'ineligible' ? 'Reason it is ineligible' : 'Note (optional)'} value={text} onChangeText={setText} />
        <Text style={{ ...typo.caption, color: colors.muted }}>If unsure, keep it as Pending verification and ask your accountant.</Text>
      </Dialog.Content>
      <Dialog.Actions><Button onPress={close}>Cancel</Button><Button onPress={() => d && onSave(d.itcItem, d.status, text)}>Save</Button></Dialog.Actions>
    </Dialog>
  );
}
