import React, { useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Dialog, Portal, Text, TextInput } from 'react-native-paper';
import { Card, Chip, EmptyState, KeyValue, Loading, Money, Row, Screen, SectionCard, SegmentRow, StatusChip, Button } from '@/ui/components';
import { PaymentDialog } from '@/ui/PaymentDialog';
import { colors, spacing, typo } from '@/ui/theme';
import { confirm, dmy, todayIso, useAction, useDbQuery, useUndoable } from '@/ui/hooks';
import { notify } from '@/ui/notify';
import { useSession } from '@/state/session';
import { usePreview } from '@/state/preview';
import { getBranding, type BrandSizes } from '@/services/branding';
import { cancelInvoice, deleteCancelledInvoice, duplicateInvoice, getInvoiceFull, renumberUnsyncedInvoice, setArchived, voidPayment, restorePayment } from '@/services/invoiceService';
import { getRow } from '@/db/rowStore';
import { buildInvoiceBody, wrapDocument, type CopyKind } from '@/export/invoiceHtml';
import { generateInvoicePdfs, generateInvoiceXlsx, invoiceMessage } from '@/export/actions';
import { printHtml, saveToDevice, shareFile, shareViaWhatsApp, type GeneratedFile } from '@/platform/files';
import { bpToPercent, formatINR, milliToDecimal } from '@/domain/money';
import type { Row as DbRow } from '@/db/types';
import { toastError } from '@/ui/toast';

type CopyChoice = CopyKind | 'both';

export default function InvoiceDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const env = useSession((s) => s.env)!;
  const companyId = useSession((s) => s.companyId)!;
  const run = useAction();
  const undoable = useUndoable();
  const setPreview = usePreview((p) => p.set);
  const [copy, setCopy] = useState<CopyChoice>('original');
  const [busy, setBusy] = useState<string | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');

  const { data } = useDbQuery(async (db) => {
    const full = await getInvoiceFull(db, id);
    const company = await getRow(db, 'companies', companyId);
    const audit = full ? await db.all<DbRow>(`SELECT action, details, created_at FROM invoice_audit_logs WHERE invoice_id=? ORDER BY created_at DESC`, [id]) : [];
    const conflict = full ? await db.first(`SELECT reason FROM sync_conflicts WHERE row_id=? AND resolved_at IS NULL`, [id]) : null;
    return { full, company, audit, conflict };
  }, [id]);

  if (!data) return <Screen><Loading /></Screen>;
  const { full, company, audit, conflict } = data;
  if (!full) return <Screen><EmptyState title="Invoice not found" /></Screen>;
  const inv = full.invoice;
  const issued = inv.status === 'issued';
  const methods = ((company?.payment_methods as string[]) ?? ['Cash', 'UPI', 'Bank Transfer', 'Cheque']);
  const copies: CopyKind[] = copy === 'both' ? ['original', 'duplicate'] : [copy];
  const baseName = `Invoice_${String(inv.invoice_number ?? 'draft').replace(/\//g, '-')}`;

  const withBusy = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try { await fn(); } catch (e) { toastError('Something went wrong', (e as Error).message); } finally { setBusy(null); }
  };
  const makePdf = async (): Promise<GeneratedFile> => (await generateInvoicePdfs(env.db, { fulls: [full], copies, companyId, baseName }))[0]!;

  const view = async () => {
    const build = (b: BrandSizes) => wrapDocument(copies.map((c) => buildInvoiceBody(full, c, { logoData: company?.logo_data as string, signatureData: company?.signature_data as string, ...b })));
    setPreview(build(await getBranding(env.db)), String(inv.invoice_number), build);
    router.push('/preview');
  };
  const download = () => withBusy('pdf', async () => {
    const f = await makePdf();
    const uri = await saveToDevice(f);
    notify(uri ? `Saved ${f.name}` : 'Save cancelled');
  });
  const excel = () => withBusy('xlsx', async () => {
    const f = await generateInvoiceXlsx(env.db, [full], baseName);
    const uri = await saveToDevice(f);
    notify(uri ? `Saved ${f.name}` : 'Save cancelled');
  });
  const print = () => withBusy('print', async () => {
    const b = await getBranding(env.db);
    await printHtml(wrapDocument(copies.map((c) => buildInvoiceBody(full, c, { logoData: company?.logo_data as string, signatureData: company?.signature_data as string, ...b }))));
  });
  const share = () => withBusy('share', async () => { const r = await shareFile(await makePdf(), `Invoice ${inv.invoice_number}`); if (!r.ok) toastError('Could not share', r.message); });
  const whatsapp = () => withBusy('wa', async () => {
    const r = await shareViaWhatsApp(await makePdf(), invoiceMessage(full));
    notify(r.ok ? r.note : r.message, r.ok ? undefined : 'WhatsApp');
  });

  const doCancel = async () => {
    const ok = await run(() => cancelInvoice(env, id, reason));
    if (ok) { setCancelOpen(false); setReason(''); notify('Invoice cancelled'); }
  };
  const doDelete = async () => {
    if (!(await confirm('Delete this cancelled invoice?', 'It is removed from your lists and reports. The deletion is recorded in the audit trail.', 'Delete', true))) return;
    const ok = await run(() => deleteCancelledInvoice(env, id));
    if (ok) { notify('Invoice deleted'); router.back(); }
  };
  const duplicate = async () => {
    const newId = await run(() => duplicateInvoice(env, id, todayIso()));
    if (newId) router.push(`/invoice/new?id=${newId}`);
  };
  const renumber = async () => {
    if (!(await confirm('Renumber invoice?', 'Another device already used this number. This invoice will get the next free number. This is recorded in the audit trail.', 'Renumber'))) return;
    const n = await run(() => renumberUnsyncedInvoice(env, id));
    if (n) notify(`New number: ${n}`);
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: String(inv.invoice_number ?? 'Draft') }} />
      <Card style={{ marginBottom: spacing.md }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="titleLarge" style={{ fontWeight: '700' }}>{String(inv.invoice_number ?? 'Draft')}</Text>
          <StatusChip status={issued ? full.paymentStatus : String(inv.status)} />
        </Row>
        <Text style={{ fontWeight: '600', marginTop: 4 }}>{String(inv.buyer_name)}</Text>
        <Text style={{ color: colors.muted }}>{dmy(inv.invoice_date as string)} · {inv.payment_type === 'cash' ? 'Cash' : 'Credit'}{inv.due_date ? ` · due ${dmy(inv.due_date as string)}` : ''}</Text>
        <Row style={{ marginTop: 6, flexWrap: 'wrap' }}>
          <StatusChip status={String(inv.sync_status ?? 'pending')} />
          {inv.supply_type === 'inter' ? <Chip label="IGST (inter-state)" tone="blue" /> : <Chip label="CGST + SGST" tone="blue" />}
          {inv.archived ? <Chip label="Archived" tone="gray" /> : null}
        </Row>
        {inv.status === 'cancelled' ? <Text style={{ color: colors.red, marginTop: 6 }}>Cancelled: {String(inv.cancel_reason)}</Text> : null}
      </Card>

      {conflict ? (
        <Card style={{ marginBottom: spacing.md, borderColor: colors.red }}>
          <Text style={{ color: colors.red, fontWeight: '700' }}>Sync conflict</Text>
          <Text style={{ marginVertical: 4 }}>
            {(conflict as { reason: string }).reason === 'duplicate_invoice_number'
              ? 'Another device already issued this invoice number, so this invoice is NOT in the cloud yet. Renumber it to continue.'
              : 'This invoice differs from the cloud copy. Resolve it in Sync & backup.'}
          </Text>
          {(conflict as { reason: string }).reason === 'duplicate_invoice_number' ? <Button mode="contained" onPress={renumber}>Renumber this invoice</Button> : <Button mode="outlined" onPress={() => router.push('/sync')}>Open sync details</Button>}
        </Card>
      ) : null}

      <SectionCard title="Items">
        {full.items.map((it) => (
          <View key={it.id as string} style={{ borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 6 }}>
            <Text style={{ fontWeight: '600' }}>{it.name as string}</Text>
            <Text style={{ color: colors.muted, ...typo.caption }}>
              {milliToDecimal(it.quantity_milli as number)} {it.uom as string} × {formatINR(it.rate_paise as number)}{it.hsn ? ` · HSN ${it.hsn as string}` : ''} · {it.tax_category === 'taxable' ? `GST ${bpToPercent(it.gst_rate_bp as number)}%` : it.tax_category === 'exempt' ? 'Exempt' : 'Zero rated'}
            </Text>
            <Row style={{ justifyContent: 'space-between' }}><Text style={{ color: colors.muted, ...typo.caption }}>Taxable {formatINR(it.taxable_paise as number)}</Text><Money paise={it.line_total_paise as number} bold /></Row>
          </View>
        ))}
        <KeyValue k="Taxable amount" v={formatINR(inv.taxable_paise as number)} />
        {(inv.discount_paise as number) > 0 ? <KeyValue k="Discount" v={`− ${formatINR(inv.discount_paise as number)}`} /> : null}
        {(inv.cgst_paise as number) > 0 ? <KeyValue k="CGST" v={formatINR(inv.cgst_paise as number)} /> : null}
        {(inv.sgst_paise as number) > 0 ? <KeyValue k="SGST" v={formatINR(inv.sgst_paise as number)} /> : null}
        {(inv.igst_paise as number) > 0 ? <KeyValue k="IGST" v={formatINR(inv.igst_paise as number)} /> : null}
        {(inv.other_charges_paise as number) > 0 ? <KeyValue k={String(inv.other_charges_label ?? 'Other charges')} v={formatINR(inv.other_charges_paise as number)} /> : null}
        <KeyValue k="Round off" v={formatINR(inv.round_off_paise as number)} />
        <KeyValue k="Grand total" v={formatINR(inv.grand_total_paise as number)} bold />
        <Text style={{ color: colors.muted, ...typo.caption }}>{String(inv.amount_in_words ?? '')}</Text>
      </SectionCard>

      {issued ? (
        <SectionCard title="Payments" right={full.outstandingPaise > 0 ? <Button compact mode="contained" onPress={() => setPayOpen(true)}>Record payment</Button> : <Chip label="Fully paid" tone="green" />}>
          <KeyValue k="Received" v={formatINR(full.paidPaise)} />
          <KeyValue k="Outstanding" v={<Money paise={full.outstandingPaise} bold color={full.outstandingPaise ? colors.orange : colors.green} />} />
          {full.payments.map((p) => (
            <Row key={p.id as string} style={{ justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 6 }}>
              <View style={{ flex: 1 }}>
                <Text>{dmy(p.payment_date as string)} · {p.method as string}</Text>
                {p.reference ? <Text style={{ color: colors.muted, ...typo.caption }}>Ref {p.reference as string}</Text> : null}
              </View>
              <Money paise={p.amount_paise as number} bold />
              <Button compact textColor={colors.red} onPress={() => void undoable(() => voidPayment(env, p.id as string), () => restorePayment(env, p.id as string), 'Payment voided')}>Void</Button>
            </Row>
          ))}
        </SectionCard>
      ) : null}

      {issued || inv.status === 'cancelled' ? (
        <SectionCard title="Share & export">
          <Text style={{ color: colors.muted, ...typo.caption }}>PDF copy</Text>
          <SegmentRow value={copy} onChange={setCopy} options={[{ value: 'original', label: 'Original (Buyer)' }, { value: 'duplicate', label: 'Duplicate (Supplier)' }, { value: 'both', label: 'Both' }]} />
          <Row style={{ flexWrap: 'wrap' }}>
            <Button mode="outlined" icon="eye" onPress={view}>View</Button>
            <Button mode="outlined" icon="download" onPress={download} loading={busy === 'pdf'} disabled={!!busy}>Download PDF</Button>
            <Button mode="outlined" icon="file-excel" onPress={excel} loading={busy === 'xlsx'} disabled={!!busy}>Excel</Button>
            <Button mode="outlined" icon="printer" onPress={print} loading={busy === 'print'} disabled={!!busy}>Print</Button>
            <Button mode="outlined" icon="share-variant" onPress={share} loading={busy === 'share'} disabled={!!busy}>Share PDF</Button>
            <Button mode="contained" icon="whatsapp" onPress={whatsapp} loading={busy === 'wa'} disabled={!!busy} buttonColor={colors.green}>WhatsApp</Button>
          </Row>
        </SectionCard>
      ) : (
        <Button mode="contained" onPress={() => router.push(`/invoice/new?id=${id}`)} style={{ marginBottom: spacing.md }}>Continue editing draft</Button>
      )}

      {issued ? <Button mode="contained-tonal" icon="pencil" onPress={() => router.push(`/invoice/new?id=${id}`)} style={{ marginBottom: spacing.md }}>Edit invoice (returns, corrections)</Button> : null}

      <SectionCard title="Actions" collapsible initiallyOpen={false}>
        <Button mode="outlined" icon="content-copy" onPress={duplicate}>Duplicate as new draft</Button>
        <Button mode="outlined" icon="archive-outline" onPress={() => run(() => setArchived(env, id, !inv.archived))}>{inv.archived ? 'Unarchive' : 'Archive'}</Button>
        {issued ? <Button mode="outlined" icon="cancel" textColor={colors.red} onPress={() => setCancelOpen(true)}>Cancel invoice…</Button> : null}
        {inv.status === 'cancelled' ? <Button mode="outlined" icon="delete-outline" textColor={colors.red} onPress={() => void doDelete()}>Delete cancelled invoice</Button> : null}
        <Text style={{ color: colors.muted, ...typo.caption }}>An issued invoice can be edited at any time and keeps its number; every change is recorded in the history. Cancel an invoice only when it was raised by mistake. A cancelled invoice can then be deleted, and its number is used again.</Text>
      </SectionCard>

      <SectionCard title="Audit trail" collapsible initiallyOpen={false}>
        {audit.map((a, n) => <Text key={n} style={{ ...typo.caption }}>{String(a.created_at).replace('T', ' ').slice(0, 16)} · {String(a.action).replace(/_/g, ' ')}</Text>)}
      </SectionCard>

      {issued ? <PaymentDialog invoiceId={id} outstandingPaise={full.outstandingPaise} visible={payOpen} onDismiss={() => setPayOpen(false)} methods={methods} /> : null}
      <Portal>
        <Dialog visible={cancelOpen} onDismiss={() => setCancelOpen(false)}>
          <Dialog.Title>Cancel invoice</Dialog.Title>
          <Dialog.Content>
            <Text style={{ marginBottom: 8 }}>The invoice number stays reserved and the invoice remains in your records marked CANCELLED.</Text>
            <TextInput mode="outlined" label="Reason (required)" value={reason} onChangeText={setReason} multiline />
          </Dialog.Content>
          <Dialog.Actions><Button onPress={() => setCancelOpen(false)}>Keep invoice</Button><Button textColor={colors.red} onPress={doCancel} disabled={!reason.trim()}>Cancel invoice</Button></Dialog.Actions>
        </Dialog>
      </Portal>
    </Screen>
  );
}
