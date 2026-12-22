import { localDateIso } from '@/domain/localDate';
import { calculateInvoice, computePaymentStatus, type TaxCategory } from '@/domain/invoiceCalc';
import { determineSupplyType, stateCodeFromGstin } from '@/domain/gst';
import { amountInWords } from '@/domain/amountInWords';
import { financialYearOf, trailingNumber, validateInvoiceNumberFormat } from '@/domain/invoiceNumber';
import { DUPLICATE_NUMBER_MESSAGE, getNumberingState, isNumberTaken, nextFreeNumber, numberingOf } from './numbering';
import { decodeRow, getRow, restoreRow, saveRow, type Plain, type StoreEnv } from '@/db/rowStore';
import type { Row } from '@/db/types';
import { getOpsSettings } from './opsSettings';
import { assertCanRemove, postAutoMovement, StockError, syncSourcedMovement } from './stockService';
import { formatINR } from '@/domain/money';

/** Application service for the invoice lifecycle. UI never touches SQL for writes. */

export interface ItemInput {
  id?: string;
  productId?: string | null;
  name: string;
  description?: string;
  hsn?: string;
  uom: string;
  quantityMilli: number;
  ratePaise: number;
  taxCategory: TaxCategory;
  gstRateBp: number;
  /** Manual CGST / SGST rates (bp) for a same-state supply. null/undefined = standard half-and-half split. */
  cgstBp?: number | null;
  sgstBp?: number | null;
}

export type SupplyMode = 'auto' | 'intra' | 'inter';

/** The manual split stored on a saved item, or nulls when it is just the standard half-and-half split. */
export function customSplitOf(it: { tax_category: unknown; gst_rate_bp: unknown; cgst_bp: unknown; sgst_bp: unknown; igst_bp: unknown }): { cgstBp: number | null; sgstBp: number | null } {
  const rate = Number(it.gst_rate_bp);
  const c = Number(it.cgst_bp);
  const sg = Number(it.sgst_bp);
  if (it.tax_category !== 'taxable' || Number(it.igst_bp) > 0 || (c === 0 && sg === 0)) return { cgstBp: null, sgstBp: null };
  const half = Math.floor(rate / 2);
  return c === half && sg === rate - half && c + sg === rate ? { cgstBp: null, sgstBp: null } : { cgstBp: c, sgstBp: sg };
}

export interface InvoiceInput {
  id?: string;
  companyId: string;
  customerId?: string | null;
  buyerName: string;
  buyerAddress?: string;
  buyerIdType: 'gstin' | 'aadhaar' | 'none';
  buyerIdNumber?: string;
  buyerState?: string;
  buyerStateCode?: string;
  buyerPhone?: string;
  buyerEmail?: string;
  buyerPinCode?: string;
  invoiceDate: string; // YYYY-MM-DD
  /** Number to issue with. Empty in automatic mode = take the next free number. Ignored for drafts. */
  invoiceNumber?: string;
  dueDate?: string | null;
  paymentType: 'cash' | 'credit';
  challanNo?: string;
  ewayBillNo?: string;
  reverseCharge?: boolean;
  /** auto = decided by buyer state; intra = force CGST + SGST; inter = force IGST. */
  supplyMode?: SupplyMode;
  /** Take the quantities out of stock when issued. Undefined = the "Link billing with inventory" default. */
  syncInventory?: boolean;
  items: ItemInput[];
  discountPaise?: number;
  otherChargesPaise?: number;
  otherChargesLabel?: string;
  notes?: string;
  duplicatedFromId?: string | null;
}

export class InvoiceError extends Error {}

async function audit(env: StoreEnv, invoiceId: string, action: string, details: Plain = {}) {
  await saveRow(env, 'invoice_audit_logs', { invoice_id: invoiceId, action, details }, { inTx: true });
}

export function validateInvoiceInput(i: InvoiceInput, forIssue: boolean): string[] {
  const errs: string[] = [];
  if (!i.buyerName.trim()) errs.push('Buyer name is required');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.invoiceDate)) errs.push('Invoice date is invalid');
  if (forIssue) {
    if (i.items.length === 0) errs.push('Add at least one item');
    if (i.paymentType === 'credit' && !i.dueDate) { /* due date is optional */ }
    if (i.buyerIdType !== 'none' && !i.buyerIdNumber?.trim()) errs.push('Enter the buyer GSTIN / Aadhaar number');
  }
  // Drafts may be incomplete; item rules are enforced when issuing.
  if (forIssue) i.items.forEach((it, n) => {
    if (!it.name.trim()) errs.push(`Item ${n + 1}: name is required`);
    if (it.quantityMilli <= 0) errs.push(`Item ${n + 1}: quantity must be greater than zero`);
    if (it.ratePaise < 0) errs.push(`Item ${n + 1}: rate cannot be negative`);
  });
  return errs;
}

function compute(i: InvoiceInput, companyStateCode: string) {
  const stateCode = i.buyerStateCode || (i.buyerIdType === 'gstin' && i.buyerIdNumber ? stateCodeFromGstin(i.buyerIdNumber) : null);
  const mode = i.supplyMode ?? 'auto';
  const supply = mode === 'auto' ? determineSupplyType(companyStateCode, stateCode) : mode;
  const calc = calculateInvoice({
    supply,
    discountPaise: i.discountPaise ?? 0,
    otherChargesPaise: i.otherChargesPaise ?? 0,
    lines: i.items.map((it) => ({
      quantityMilli: it.quantityMilli, ratePaise: it.ratePaise, gstRateBp: it.gstRateBp, taxCategory: it.taxCategory,
      cgstBpOverride: it.cgstBp ?? null, sgstBpOverride: it.sgstBp ?? null,
    })),
  });
  return { supply, calc, stateCode };
}

/** Everything except images (kept small); the invoice keeps these values forever. */
function snapshotOf(company: Plain): Plain {
  const { logo_data, signature_data, ...rest } = company;
  void logo_data; void signature_data;
  return rest;
}

/** The number the next issued invoice will get (a suggestion; the real one is checked again inside the issuing transaction). */
export async function peekNextInvoiceNumber(env: StoreEnv, companyId: string, invoiceDate: string): Promise<string> {
  return (await getNumberingState(env, companyId, invoiceDate))?.nextNumber ?? '';
}

async function writeInvoice(env: StoreEnv, i: InvoiceInput, status: 'draft' | 'issued'): Promise<string> {
  const errs = validateInvoiceInput(i, status === 'issued');
  if (errs.length) throw new InvoiceError(errs.join('\n'));

  return env.db.transaction(async () => {
    const company = await getRow(env.db, 'companies', i.companyId);
    if (!company) throw new InvoiceError('Business profile not found. Set it up first.');
    const existing = i.id ? await getRow(env.db, 'invoices', i.id) : null;
    if (existing && existing.status === 'cancelled') throw new InvoiceError('A cancelled invoice cannot be edited. Duplicate it as a new draft instead.');
    // An issued invoice stays issued with the same number: it is corrected in place (for example after a return of broken bricks).
    const revising = !!existing && existing.status === 'issued';
    if (revising && status !== 'issued') throw new InvoiceError('An issued invoice cannot go back to a draft.');
    if (revising && financialYearOf(i.invoiceDate) !== String(existing!.fiscal_year)) {
      throw new InvoiceError(`The invoice date must stay in financial year ${String(existing!.fiscal_year)}, because the invoice number belongs to that year.`);
    }

    const { supply, calc, stateCode } = compute(i, String(company.state_code ?? '08'));
    const fy = financialYearOf(i.invoiceDate);
    const series = String(company.device_code ?? '');

    let number: string | null = (existing?.invoice_number as string | null) ?? null;
    let seq: number | null = (existing?.invoice_seq as number | null) ?? null;
    let numberSource: 'auto' | 'manual' | null = null;
    if (status === 'issued' && !number) {
      const ns = numberingOf(company);
      const typed = i.invoiceNumber?.trim();
      if (typed) {
        const bad = validateInvoiceNumberFormat(typed);
        if (bad) throw new InvoiceError(bad);
        if (await isNumberTaken(env, i.companyId, typed, fy, i.id)) {
          const free = await nextFreeNumber(env, i.companyId, ns, i.invoiceDate, i.id);
          throw new InvoiceError(`${DUPLICATE_NUMBER_MESSAGE} (Next free number: ${free.number})`);
        }
        number = typed;
        seq = trailingNumber(typed);
        numberSource = 'manual';
      } else {
        if (ns.mode === 'manual') throw new InvoiceError('Enter an invoice number.');
        const free = await nextFreeNumber(env, i.companyId, ns, i.invoiceDate, i.id);
        number = free.number;
        seq = free.seq;
        numberSource = 'auto';
        const bad = validateInvoiceNumberFormat(number);
        if (bad) throw new InvoiceError(`${bad} Check Invoice numbering in Settings.`);
      }
    }

    const syncInventory = i.syncInventory ?? (revising ? !!existing!.inventory_sync : (await getOpsSettings(env.db)).linkBilling);
    const now = env.clock.now();
    if (revising) {
      const paid = await paidTotal(env.db, i.id!);
      if (calc.totals.grandTotalPaise < paid) {
        throw new InvoiceError(`Payments of ${formatINR(paid)} are already recorded, which is more than the new total of ${formatINR(calc.totals.grandTotalPaise)}. Void or reduce a payment first.`);
      }
    }
    const before = revising ? { grand_total_paise: Number(existing!.grand_total_paise), buyer_name: String(existing!.buyer_name) } : null;
    const inv = await saveRow(env, 'invoices', {
      id: i.id,
      company_id: i.companyId,
      customer_id: i.customerId ?? null,
      invoice_number: number,
      invoice_seq: seq,
      fiscal_year: fy,
      series,
      status,
      invoice_date: i.invoiceDate,
      due_date: i.dueDate ?? null,
      payment_type: i.paymentType,
      challan_no: i.challanNo || null,
      eway_bill_no: i.ewayBillNo || null,
      reverse_charge: !!i.reverseCharge,
      supply_type: supply,
      supply_mode: i.supplyMode ?? 'auto',
      inventory_sync: syncInventory,
      buyer_name: i.buyerName.trim(),
      buyer_address: i.buyerAddress || null,
      buyer_id_type: i.buyerIdType,
      buyer_id_number: i.buyerIdNumber?.trim().toUpperCase() || null,
      buyer_state: i.buyerState || null,
      buyer_state_code: stateCode ?? null,
      buyer_phone: i.buyerPhone || null,
      buyer_email: i.buyerEmail || null,
      buyer_pin_code: i.buyerPinCode || null,
      company_snapshot: snapshotOf(company),
      total_quantity_milli: calc.totals.totalQuantityMilli,
      gross_paise: calc.totals.grossPaise,
      discount_paise: calc.totals.discountPaise,
      taxable_paise: calc.totals.taxablePaise,
      cgst_paise: calc.totals.cgstPaise,
      sgst_paise: calc.totals.sgstPaise,
      igst_paise: calc.totals.igstPaise,
      other_charges_paise: calc.totals.otherChargesPaise,
      other_charges_label: i.otherChargesLabel || null,
      round_off_paise: calc.totals.roundOffPaise,
      grand_total_paise: calc.totals.grandTotalPaise,
      amount_in_words: amountInWords(calc.totals.grandTotalPaise),
      notes: i.notes || null,
      issued_at: revising ? existing!.issued_at : status === 'issued' ? now : null,
      archived: revising ? !!existing!.archived : false,
      duplicated_from_id: i.duplicatedFromId ?? null,
    }, { inTx: true });
    const invoiceId = inv.id as string;

    // Items: upsert current ones, soft-delete removed ones (drafts only reach here).
    const keep = new Set<string>();
    const savedItems: { rowId: string; it: ItemInput }[] = [];
    for (let n = 0; n < i.items.length; n++) {
      const it = i.items[n]!;
      const l = calc.lines[n]!;
      const row = await saveRow(env, 'invoice_items', {
        id: it.id, invoice_id: invoiceId, position: n, product_id: it.productId ?? null, name: it.name.trim(),
        description: it.description || null, hsn: it.hsn || null, uom: it.uom, quantity_milli: it.quantityMilli,
        rate_paise: it.ratePaise, tax_category: it.taxCategory, gst_rate_bp: it.taxCategory === 'taxable' ? (l.cgstBp + l.sgstBp + l.igstBp) : 0,
        cgst_bp: l.cgstBp, sgst_bp: l.sgstBp, igst_bp: l.igstBp, gross_paise: l.grossPaise, discount_paise: l.discountPaise,
        taxable_paise: l.taxablePaise, cgst_paise: l.cgstPaise, sgst_paise: l.sgstPaise, igst_paise: l.igstPaise,
        line_total_paise: l.totalPaise, deleted_at: null,
      }, { inTx: true });
      keep.add(row.id as string);
      savedItems.push({ rowId: row.id as string, it });
    }
    const olds = await env.db.all<Row>(`SELECT id FROM invoice_items WHERE invoice_id=? AND deleted_at IS NULL`, [invoiceId]);
    for (const o of olds) if (!keep.has(o.id as string)) await saveRow(env, 'invoice_items', { id: o.id, deleted_at: now }, { inTx: true });

    const oldSum = await env.db.all<Row>(`SELECT id FROM invoice_tax_summary WHERE invoice_id=? AND deleted_at IS NULL`, [invoiceId]);
    for (const o of oldSum) await saveRow(env, 'invoice_tax_summary', { id: o.id, deleted_at: now }, { inTx: true });
    for (const s of calc.taxSummary) {
      await saveRow(env, 'invoice_tax_summary', {
        invoice_id: invoiceId, gst_rate_bp: s.gstRateBp, taxable_paise: s.taxablePaise,
        cgst_paise: s.cgstPaise, sgst_paise: s.sgstPaise, igst_paise: s.igstPaise,
      }, { inTx: true });
    }

    // Inventory: only when this invoice is set to sync, and only for products that track stock
    // (services and non-stock items are skipped). Each line posts once, keyed by the invoice item.
    if (revising) try {
      // Corrected in place: change the stock postings by the difference only, remove those of deleted lines.
      const removedRows = olds.filter((o) => !keep.has(o.id as string));
      for (const o of removedRows) await syncSourcedMovement(env, `invoice:${invoiceId}:${o.id as string}`, null, 'this invoice line');
      for (const { rowId, it } of savedItems) {
        const prod = it.productId ? await getRow(env.db, 'products', it.productId) : null;
        const tracked = !!(syncInventory && prod && !prod.deleted_at && prod.track_inventory);
        await syncSourcedMovement(env, `invoice:${invoiceId}:${rowId}`, tracked
          ? { productId: it.productId!, type: 'sale', quantityMilli: -it.quantityMilli, date: i.invoiceDate, invoiceId, notes: `Invoice ${number}` } : null,
        String(prod?.name ?? it.name));
      }
    } catch (e) { if (e instanceof StockError) throw new InvoiceError(e.message); throw e; } else if (status === 'issued' && syncInventory) {
      const lines: { rowId: string; productId: string; name: string; qty: number }[] = [];
      for (const { rowId, it } of savedItems) {
        if (!it.productId) continue;
        const prod = await getRow(env.db, 'products', it.productId);
        if (prod && !prod.deleted_at && prod.track_inventory) lines.push({ rowId, productId: it.productId, name: String(prod.name), qty: it.quantityMilli });
      }
      const need = new Map<string, { name: string; qty: number }>();
      for (const l of lines) need.set(l.productId, { name: l.name, qty: (need.get(l.productId)?.qty ?? 0) + l.qty });
      for (const [productId, n] of need) {
        try { await assertCanRemove(env, productId, n.qty, n.name); } catch (e) { if (e instanceof StockError) throw new InvoiceError(e.message); throw e; }
      }
      for (const l of lines) {
        await postAutoMovement(env, {
          sourceKey: `invoice:${invoiceId}:${l.rowId}`, productId: l.productId, type: 'sale', quantityMilli: -l.qty,
          date: i.invoiceDate, invoiceId, notes: `Invoice ${number}`,
        });
      }
    }

    await audit(env, invoiceId, revising ? 'revised' : status === 'issued' ? 'issued' : existing ? 'draft_updated' : 'draft_created', {
      number, grand_total_paise: calc.totals.grandTotalPaise, ...(numberSource ? { number_source: numberSource } : {}),
      ...(before ? { before } : {}),
    });
    return invoiceId;
  });
}

export const saveDraft = (env: StoreEnv, i: InvoiceInput) => writeInvoice(env, i, 'draft');
export const issueInvoice = (env: StoreEnv, i: InvoiceInput) => writeInvoice(env, i, 'issued');

export async function cancelInvoice(env: StoreEnv, id: string, reason: string): Promise<true> {
  if (!reason.trim()) throw new InvoiceError('A cancellation reason is required');
  await env.db.transaction(async () => {
    const inv = await getRow(env.db, 'invoices', id);
    if (!inv) throw new InvoiceError('Invoice not found');
    if (inv.status === 'cancelled') throw new InvoiceError('Invoice is already cancelled');
    if (inv.status === 'draft') throw new InvoiceError('Drafts can be deleted instead of cancelled');
    await saveRow(env, 'invoices', { id, status: 'cancelled', cancelled_at: env.clock.now(), cancel_reason: reason.trim() }, { inTx: true });
    // A cancelled invoice gives its stock back: a reversal movement per sale line (the sale itself stays in the history).
    const moves = await env.db.all<Row>(`SELECT id, product_id, quantity_milli FROM stock_movements WHERE invoice_id=? AND movement_type='sale' AND deleted_at IS NULL`, [id]);
    for (const m of moves) {
      await postAutoMovement(env, {
        sourceKey: `invoice:${id}:${m.id as string}:reversal`, productId: m.product_id as string, type: 'sale_reversal',
        quantityMilli: -Number(m.quantity_milli), date: localDateIso(), invoiceId: id, notes: `Cancelled ${String(inv.invoice_number ?? '')}`.trim(),
      });
    }
    await audit(env, id, 'cancelled', { reason: reason.trim() });
  });
  return true;
}

/**
 * Remove a CANCELLED invoice from the books. Issued invoices must be cancelled first (GST: an issued
 * number may never silently disappear). Only the invoice row is soft-deleted; its items stay for the audit trail.
 */
export async function deleteCancelledInvoice(env: StoreEnv, id: string): Promise<true> {
  await env.db.transaction(async () => {
    const inv = await getRow(env.db, 'invoices', id);
    if (!inv || inv.deleted_at) throw new InvoiceError('Invoice not found');
    if (inv.status === 'draft') throw new InvoiceError('Use delete draft for drafts');
    if (inv.status !== 'cancelled') throw new InvoiceError('Cancel the invoice first, then it can be deleted');
    const now = env.clock.now();
    const pays = await env.db.all<Row>(`SELECT id FROM invoice_payments WHERE invoice_id=? AND deleted_at IS NULL`, [id]);
    for (const p of pays) await saveRow(env, 'invoice_payments', { id: p.id, deleted_at: now }, { inTx: true });
    await saveRow(env, 'invoices', { id, deleted_at: now }, { inTx: true });
    await audit(env, id, 'invoice_deleted', { number: inv.invoice_number });
  });
  return true;
}

export async function deleteDraft(env: StoreEnv, id: string): Promise<true> {
  await env.db.transaction(async () => {
    const inv = await getRow(env.db, 'invoices', id);
    if (!inv) return;
    if (inv.status !== 'draft') throw new InvoiceError('Only drafts can be deleted');
    const now = env.clock.now();
    for (const t of ['invoice_items', 'invoice_tax_summary']) {
      const rows = await env.db.all<Row>(`SELECT id FROM ${t} WHERE invoice_id=? AND deleted_at IS NULL`, [id]);
      for (const r of rows) await saveRow(env, t, { id: r.id, deleted_at: now }, { inTx: true });
    }
    await saveRow(env, 'invoices', { id, deleted_at: now }, { inTx: true });
    await audit(env, id, 'draft_deleted');
  });
  return true;
}

/** Undo of `deleteDraft`: brings back the draft with the lines that were removed together with it. */
export async function restoreDraft(env: StoreEnv, id: string): Promise<true> {
  await env.db.transaction(async () => {
    const inv = await getRow(env.db, 'invoices', id);
    if (!inv || !inv.deleted_at) throw new InvoiceError('Draft not found');
    if (inv.status !== 'draft') throw new InvoiceError('Only drafts can be restored');
    const stamp = inv.deleted_at as string;
    for (const t of ['invoice_items', 'invoice_tax_summary']) {
      const rows = await env.db.all<Row>(`SELECT id FROM ${t} WHERE invoice_id=? AND deleted_at=?`, [id, stamp]);
      for (const r of rows) await restoreRow(env, t, r.id as string, { inTx: true });
    }
    await restoreRow(env, 'invoices', id, { inTx: true });
    await audit(env, id, 'draft_restored');
  });
  return true;
}

export async function setArchived(env: StoreEnv, id: string, archived: boolean): Promise<void> {
  await env.db.transaction(async () => {
    await saveRow(env, 'invoices', { id, archived }, { inTx: true });
    await audit(env, id, archived ? 'archived' : 'unarchived');
  });
}

/** New DRAFT using an existing invoice as a template; gets its own number only when issued. */
export async function duplicateInvoice(env: StoreEnv, id: string, today: string): Promise<string> {
  const full = await getInvoiceFull(env.db, id);
  if (!full) throw new InvoiceError('Invoice not found');
  const inv = full.invoice;
  return saveDraft(env, {
    companyId: inv.company_id as string,
    customerId: inv.customer_id as string | null,
    buyerName: inv.buyer_name as string,
    buyerAddress: (inv.buyer_address as string) ?? undefined,
    buyerIdType: inv.buyer_id_type as 'gstin' | 'aadhaar' | 'none',
    buyerIdNumber: (inv.buyer_id_number as string) ?? undefined,
    buyerState: (inv.buyer_state as string) ?? undefined,
    buyerStateCode: (inv.buyer_state_code as string) ?? undefined,
    buyerPhone: (inv.buyer_phone as string) ?? undefined,
    buyerEmail: (inv.buyer_email as string) ?? undefined,
    buyerPinCode: (inv.buyer_pin_code as string) ?? undefined,
    invoiceDate: today,
    paymentType: inv.payment_type as 'cash' | 'credit',
    reverseCharge: !!inv.reverse_charge,
    supplyMode: ((inv.supply_mode as SupplyMode) ?? 'auto'),
    discountPaise: inv.discount_paise as number,
    otherChargesPaise: inv.other_charges_paise as number,
    otherChargesLabel: (inv.other_charges_label as string) ?? undefined,
    duplicatedFromId: id,
    items: full.items.map((it) => ({
      productId: it.product_id as string | null, name: it.name as string, description: (it.description as string) ?? undefined,
      hsn: (it.hsn as string) ?? undefined, uom: it.uom as string, quantityMilli: it.quantity_milli as number,
      ratePaise: it.rate_paise as number, taxCategory: it.tax_category as TaxCategory, gstRateBp: it.gst_rate_bp as number,
      ...customSplitOf(it as never),
    })),
  });
}

/**
 * Renumber an invoice whose number collided in the cloud. Allowed ONLY if the invoice never
 * reached the cloud (server_version = 0). Explicit user action, fully audited.
 */
export async function renumberUnsyncedInvoice(env: StoreEnv, id: string, desired?: string): Promise<string> {
  return env.db.transaction(async () => {
    const raw = await env.db.first<Row>(`SELECT * FROM invoices WHERE id=?`, [id]);
    if (!raw) throw new InvoiceError('Invoice not found');
    if (Number(raw.server_version) !== 0) throw new InvoiceError('This invoice already exists in the cloud and cannot be renumbered');
    const inv = decodeRow('invoices', raw);
    const company = await getRow(env.db, 'companies', inv.company_id as string);
    if (!company) throw new InvoiceError('Business profile missing');
    // Pull may have raised the highest number since; take the next free one (or the one the user chose).
    const ns = numberingOf(company);
    let number: string; let seq: number | null;
    if (desired?.trim()) {
      number = desired.trim();
      const bad = validateInvoiceNumberFormat(number);
      if (bad) throw new InvoiceError(bad);
      if (await isNumberTaken(env, inv.company_id as string, number, String(inv.fiscal_year), id)) throw new InvoiceError(DUPLICATE_NUMBER_MESSAGE);
      seq = trailingNumber(number);
    } else {
      const free = await nextFreeNumber(env, inv.company_id as string, ns, inv.invoice_date as string, id);
      number = free.number; seq = free.seq;
    }
    // saveRow sets number + sync_status='pending' in one statement, so the unique index applies to the NEW number.
    await saveRow(env, 'invoices', { id, invoice_number: number, invoice_seq: seq }, { inTx: true });
    await env.db.run(`UPDATE sync_conflicts SET resolved_at=? WHERE row_id=? AND table_name='invoices' AND resolved_at IS NULL`, [env.clock.now(), id]);
    await env.db.run(`UPDATE sync_queue SET status='pending', attempts=0, next_attempt_at=NULL, last_error=NULL WHERE row_id=? AND table_name='invoices' AND status='conflict'`, [id]);
    await audit(env, id, 'renumbered', { from: inv.invoice_number, to: number, number_source: desired?.trim() ? 'manual' : 'auto' });
    return number;
  });
}

// ------------------------------------------------------------------ payments
export interface PaymentInput {
  invoiceId: string;
  amountPaise: number;
  date: string;
  method: string;
  reference?: string;
  notes?: string;
}

export async function paidTotal(env: StoreEnv['db'], invoiceId: string): Promise<number> {
  const r = await env.first<{ s: number | null }>(
    `SELECT SUM(amount_paise) AS s FROM invoice_payments WHERE invoice_id=? AND deleted_at IS NULL`, [invoiceId]);
  return r?.s ?? 0;
}

export async function recordPayment(env: StoreEnv, p: PaymentInput): Promise<string> {
  if (!Number.isInteger(p.amountPaise) || p.amountPaise <= 0) throw new InvoiceError('Enter a payment amount greater than zero');
  return env.db.transaction(async () => {
    const inv = await getRow(env.db, 'invoices', p.invoiceId);
    if (!inv) throw new InvoiceError('Invoice not found');
    if (inv.status !== 'issued') throw new InvoiceError('Payments can only be recorded on issued invoices');
    const outstanding = (inv.grand_total_paise as number) - (await paidTotal(env.db, p.invoiceId));
    if (p.amountPaise > outstanding) throw new InvoiceError('Payment exceeds the outstanding balance');
    const row = await saveRow(env, 'invoice_payments', {
      invoice_id: p.invoiceId, customer_id: inv.customer_id, payment_date: p.date, amount_paise: p.amountPaise,
      method: p.method, reference: p.reference || null, notes: p.notes || null,
    }, { inTx: true });
    await audit(env, p.invoiceId, 'payment_recorded', { amount_paise: p.amountPaise, method: p.method, payment_id: row.id });
    return row.id as string;
  });
}

export async function voidPayment(env: StoreEnv, paymentId: string): Promise<void> {
  await env.db.transaction(async () => {
    const p = await getRow(env.db, 'invoice_payments', paymentId);
    if (!p || p.deleted_at) throw new InvoiceError('Payment not found');
    await saveRow(env, 'invoice_payments', { id: paymentId, deleted_at: env.clock.now() }, { inTx: true });
    await audit(env, p.invoice_id as string, 'payment_voided', { amount_paise: p.amount_paise, payment_id: paymentId });
  });
}

/** Undo of `voidPayment`. */
export async function restorePayment(env: StoreEnv, paymentId: string): Promise<void> {
  await env.db.transaction(async () => {
    const p = await getRow(env.db, 'invoice_payments', paymentId);
    if (!p || !p.deleted_at) throw new InvoiceError('Payment not found');
    const inv = await getRow(env.db, 'invoices', p.invoice_id as string);
    if (!inv || inv.deleted_at) throw new InvoiceError('The invoice for this payment no longer exists');
    if (inv.status !== 'issued') throw new InvoiceError('This invoice is cancelled, so the payment cannot be restored');
    if ((await paidTotal(env.db, p.invoice_id as string)) + Number(p.amount_paise) > Number(inv.grand_total_paise)) throw new InvoiceError('Restoring this payment would pay more than the invoice total');
    await restoreRow(env, 'invoice_payments', paymentId, { inTx: true });
    await audit(env, p.invoice_id as string, 'payment_restored', { amount_paise: p.amount_paise, payment_id: paymentId });
  });
}

// ------------------------------------------------------------------ reads
export interface InvoiceFull {
  invoice: Plain;
  items: Plain[];
  taxSummary: Plain[];
  payments: Plain[];
  paidPaise: number;
  outstandingPaise: number;
  paymentStatus: ReturnType<typeof computePaymentStatus>['status'];
}

export async function getInvoiceFull(db: StoreEnv['db'], id: string, today = localDateIso()): Promise<InvoiceFull | null> {
  const invoice = await getRow(db, 'invoices', id);
  if (!invoice || invoice.deleted_at) return null;
  const list = async (t: string, order: string) =>
    (await db.all<Row>(`SELECT * FROM ${t} WHERE invoice_id=? AND deleted_at IS NULL ORDER BY ${order}`, [id])).map((r) => decodeRow(t, r));
  const items = await list('invoice_items', 'position');
  const taxSummary = await list('invoice_tax_summary', 'gst_rate_bp');
  const payments = await list('invoice_payments', 'payment_date, created_at');
  const paidPaise = payments.reduce((a, p) => a + (p.amount_paise as number), 0);
  const { outstandingPaise, status } = computePaymentStatus(invoice.grand_total_paise as number, paidPaise, invoice.due_date as string | null, today);
  return { invoice, items, taxSummary, payments, paidPaise, outstandingPaise, paymentStatus: status };
}
