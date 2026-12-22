import { decodeRow, getRow, restoreRow, saveRow, type Plain, type StoreEnv } from '@/db/rowStore';
import type { Db, Row } from '@/db/types';
import { determineSupplyType } from '@/domain/gst';
import { formatINR } from '@/domain/money';
import { assertCanRemove } from './stockService';
import type { TaxCategory } from '@/domain/invoiceCalc';
import {
  calculatePurchase, proportionalReturn, purchasePaymentStatus, type ItcStatus, type PurchaseCalcResult,
} from '@/domain/purchaseCalc';

export class PurchaseError extends Error {}

export const DUPLICATE_BILL_MESSAGE = 'This supplier invoice number already exists for this supplier. Please verify the bill number.';
export type PurchaseType = 'goods' | 'services' | 'other';

export interface PurchaseItemInput {
  id?: string;
  productId?: string | null;
  name: string;
  description?: string;
  hsn?: string;
  uom: string;
  quantityMilli: number;
  ratePaise: number;
  discountPaise?: number;
  taxCategory: TaxCategory;
  gstRateBp: number;
  itcStatus?: ItcStatus;
  itcReason?: string;
}

export interface PurchaseInput {
  id?: string;
  supplierId?: string | null;
  /** Exactly as printed on the supplier's bill. NOT the app's own record id. */
  supplierInvoiceNo?: string;
  purchaseDate: string;
  dueDate?: string | null;
  purchaseType?: PurchaseType;
  placeOfSupplyStateCode?: string;
  paymentMethod?: string;
  notes?: string;
  items: PurchaseItemInput[];
  otherChargesPaise?: number;
  /** Round-off as printed on the bill (may be negative). */
  roundOffPaise?: number;
}

export interface PurchaseFull {
  purchase: Plain;
  items: Plain[];
  payments: Plain[];
  returns: Plain[];
  audit: Plain[];
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

async function audit(env: StoreEnv, purchaseId: string, action: string, details: Plain = {}) {
  await saveRow(env, 'purchase_audit_logs', { purchase_id: purchaseId, action, details }, { inTx: true });
}

/** Plain-language problems that stop a purchase from being saved/finalized. */
export function validatePurchaseInput(i: PurchaseInput, supplier: Plain | null, forFinalize: boolean): string[] {
  const errs: string[] = [];
  if (!ISO.test(i.purchaseDate)) errs.push('Enter the purchase date.');
  if (i.dueDate && !ISO.test(i.dueDate)) errs.push('The bill due date is not valid.');
  if (i.dueDate && ISO.test(i.purchaseDate) && i.dueDate < i.purchaseDate) errs.push('The due date cannot be before the purchase date.');
  if (!forFinalize) return errs;
  if (!supplier) errs.push('Choose the supplier.');
  const unregistered = supplier?.registration_type === 'unregistered';
  if (!i.supplierInvoiceNo?.trim() && !unregistered) errs.push("Enter the supplier's invoice / bill number as printed on their bill.");
  if (i.items.length === 0) errs.push('Add at least one item.');
  i.items.forEach((it, n) => {
    if (!it.name.trim()) errs.push(`Item ${n + 1}: enter the material name.`);
    if (it.quantityMilli <= 0) errs.push(`Item ${n + 1}: quantity must be more than zero.`);
    if (it.ratePaise < 0) errs.push(`Item ${n + 1}: rate cannot be negative.`);
  });
  return errs;
}

/** Supplier state unknown -> treated as same-state (CGST+SGST); the UI warns about it. */
export function purchaseSupply(supplierStateCode: string | null | undefined, placeOfSupply: string | null | undefined) {
  return supplierStateCode ? determineSupplyType(supplierStateCode, placeOfSupply) : 'intra';
}

function compute(i: PurchaseInput, supplier: Plain | null, companyStateCode: string): { supply: 'intra' | 'inter'; calc: PurchaseCalcResult; pos: string } {
  const pos = i.placeOfSupplyStateCode || companyStateCode;
  const supply = purchaseSupply(supplier?.state_code as string | undefined, pos);
  const calc = calculatePurchase({
    supply, otherChargesPaise: i.otherChargesPaise ?? 0, roundOffPaise: i.roundOffPaise ?? 0,
    lines: i.items.map((it) => ({
      quantityMilli: it.quantityMilli, ratePaise: it.ratePaise, discountPaise: it.discountPaise ?? 0,
      gstRateBp: it.gstRateBp, taxCategory: it.taxCategory, itcStatus: it.itcStatus,
    })),
  });
  return { supply, calc, pos };
}

/** Live totals for the entry screen (no database access). */
export function previewPurchase(i: PurchaseInput, supplier: Plain | null, companyStateCode: string) {
  return compute(i, supplier, companyStateCode);
}

async function tracksStock(env: StoreEnv, company: Plain, productId?: string | null): Promise<boolean> {
  if (!productId) return false;
  const p = await getRow(env.db, 'products', productId);
  return !!p?.track_inventory;
}

async function writePurchase(env: StoreEnv, i: PurchaseInput, status: 'draft' | 'finalized'): Promise<string> {
  return env.db.transaction(async () => {
    const company = await getRow(env.db, 'companies', await companyIdOf(env));
    if (!company) throw new PurchaseError('Business profile not found. Set it up first.');
    const existing = i.id ? await getRow(env.db, 'purchases', i.id) : null;
    if (existing && existing.status === 'cancelled') throw new PurchaseError('A cancelled purchase cannot be edited.');
    // A finalized purchase stays finalized and is corrected in place.
    const revising = !!existing && existing.status === 'finalized';
    if (revising && status !== 'finalized') throw new PurchaseError('A finalized purchase cannot go back to a draft.');
    const supplier = i.supplierId ? await getRow(env.db, 'suppliers', i.supplierId) : null;

    const errs = validatePurchaseInput(i, supplier, status === 'finalized');
    if (errs.length) throw new PurchaseError(errs.join('\n'));
    const billNo = i.supplierInvoiceNo?.trim() || null;
    if (status === 'finalized' && billNo && supplier) {
      const dup = await env.db.first<{ n: number }>(
        `SELECT COUNT(*) AS n FROM purchases WHERE supplier_id=? AND supplier_invoice_no=? AND status='finalized' AND deleted_at IS NULL AND id <> ?`,
        [supplier.id as string, billNo, i.id ?? ''],
      );
      if (Number(dup?.n ?? 0) > 0) throw new PurchaseError(DUPLICATE_BILL_MESSAGE);
    }

    const { supply, calc, pos } = compute(i, supplier, String(company.state_code ?? '08'));
    const now = env.clock.now();
    if (revising) {
      const paid = await paidTotal(env.db, i.id!);
      if (calc.totals.grandTotalPaise < paid) throw new PurchaseError(`Payments of ${formatINR(paid)} are already recorded, which is more than the new total of ${formatINR(calc.totals.grandTotalPaise)}. Void or reduce a payment first.`);
    }
    const p = await saveRow(env, 'purchases', {
      id: i.id, supplier_id: supplier ? (supplier.id as string) : null,
      supplier_name: supplier ? (supplier.name as string) : '', supplier_gstin: supplier?.gstin ?? null,
      supplier_state_code: supplier?.state_code ?? null, supplier_registration_type: supplier?.registration_type ?? null,
      supplier_invoice_no: billNo, purchase_date: i.purchaseDate, due_date: i.dueDate || null, purchase_type: i.purchaseType ?? 'goods',
      place_of_supply_state_code: pos, supply_type: supply, status, payment_method: i.paymentMethod || null, notes: i.notes || null,
      gross_paise: calc.totals.grossPaise, discount_paise: calc.totals.discountPaise, taxable_paise: calc.totals.taxablePaise,
      cgst_paise: calc.totals.cgstPaise, sgst_paise: calc.totals.sgstPaise, igst_paise: calc.totals.igstPaise,
      other_charges_paise: calc.totals.otherChargesPaise, round_off_paise: calc.totals.roundOffPaise, grand_total_paise: calc.totals.grandTotalPaise,
      itc_eligible_paise: calc.itc.eligible.totalPaise, itc_ineligible_paise: calc.itc.ineligible.totalPaise, itc_pending_paise: calc.itc.pending.totalPaise,
      finalized_at: revising ? existing!.finalized_at : status === 'finalized' ? now : null, archived: revising ? !!existing!.archived : false,
    }, { inTx: true });
    const purchaseId = p.id as string;

    const keep = new Set<string>();
    for (let n = 0; n < i.items.length; n++) {
      const it = i.items[n]!, l = calc.lines[n]!;
      const row = await saveRow(env, 'purchase_items', {
        id: it.id, purchase_id: purchaseId, position: n, product_id: it.productId ?? null, name: it.name.trim(), description: it.description || null,
        hsn: it.hsn || null, uom: it.uom, quantity_milli: it.quantityMilli, rate_paise: it.ratePaise, discount_paise: l.discountPaise,
        tax_category: it.taxCategory, gst_rate_bp: it.taxCategory === 'taxable' ? it.gstRateBp : 0,
        cgst_bp: l.cgstBp, sgst_bp: l.sgstBp, igst_bp: l.igstBp, gross_paise: l.grossPaise, taxable_paise: l.taxablePaise,
        cgst_paise: l.cgstPaise, sgst_paise: l.sgstPaise, igst_paise: l.igstPaise, line_total_paise: l.totalPaise,
        itc_status: l.itcStatus, itc_reason: it.itcReason || null, deleted_at: null,
      }, { inTx: true });
      keep.add(row.id as string);
    }
    const olds = await env.db.all<Row>(`SELECT id FROM purchase_items WHERE purchase_id=? AND deleted_at IS NULL`, [purchaseId]);
    for (const o of olds) if (!keep.has(o.id as string)) await saveRow(env, 'purchase_items', { id: o.id, deleted_at: now }, { inTx: true });

    // Stock-in: only when the owner turned inventory on AND the product opts in. Never silent: it is a ledger entry.
    if (revising) {
      // Take the old stock-in back (only what is still on the shelf can be taken back), then post the corrected one.
      const oldMoves = await env.db.all<Row>(`SELECT id, product_id, quantity_milli FROM stock_movements WHERE purchase_id=? AND movement_type='purchase' AND deleted_at IS NULL`, [purchaseId]);
      const net = new Map<string, number>();
      for (const m of oldMoves) net.set(m.product_id as string, (net.get(m.product_id as string) ?? 0) - Number(m.quantity_milli));
      for (const it of i.items) if (it.productId && (await tracksStock(env, company, it.productId))) net.set(it.productId, (net.get(it.productId) ?? 0) + it.quantityMilli);
      for (const [pid, delta] of net) if (delta < 0) {
        const prod = await getRow(env.db, 'products', pid);
        try { await assertCanRemove(env, pid, -delta, String(prod?.name ?? 'this product')); } catch (e) { throw new PurchaseError((e as Error).message); }
      }
      for (const m of oldMoves) await saveRow(env, 'stock_movements', { id: m.id, deleted_at: now }, { inTx: true });
    }
    if (status === 'finalized') {
      for (const it of i.items) {
        if (await tracksStock(env, company, it.productId)) {
          await saveRow(env, 'stock_movements', {
            product_id: it.productId, movement_type: 'purchase', quantity_milli: it.quantityMilli, movement_date: i.purchaseDate,
            purchase_id: purchaseId, notes: `Purchase ${billNo ?? ''} ${supplier?.name ?? ''}`.trim(),
          }, { inTx: true });
        }
      }
    }
    await audit(env, purchaseId, revising ? 'revised' : status === 'finalized' ? 'finalized' : existing ? 'draft_updated' : 'draft_created', {
      supplier_invoice_no: billNo, grand_total_paise: calc.totals.grandTotalPaise,
      ...(revising ? { before: { grand_total_paise: Number(existing!.grand_total_paise) } } : {}),
    });
    return purchaseId;
  });
}

async function companyIdOf(env: StoreEnv): Promise<string> {
  const r = await env.db.first<{ id: string }>(`SELECT id FROM companies WHERE deleted_at IS NULL ORDER BY created_at LIMIT 1`);
  return r?.id ?? '';
}

export const savePurchaseDraft = (env: StoreEnv, i: PurchaseInput) => writePurchase(env, i, 'draft');
export const finalizePurchase = (env: StoreEnv, i: PurchaseInput) => writePurchase(env, i, 'finalized');

/** Undo of `deletePurchaseDraft`. */
export async function restorePurchaseDraft(env: StoreEnv, id: string): Promise<void> {
  await env.db.transaction(async () => {
    const p = await getRow(env.db, 'purchases', id);
    if (!p || !p.deleted_at) throw new PurchaseError('Draft not found');
    if (p.status !== 'draft') throw new PurchaseError('Only drafts can be restored');
    for (const r of await env.db.all<Row>(`SELECT id FROM purchase_items WHERE purchase_id=? AND deleted_at=?`, [id, p.deleted_at as string])) {
      await restoreRow(env, 'purchase_items', r.id as string, { inTx: true });
    }
    await restoreRow(env, 'purchases', id, { inTx: true });
    await audit(env, id, 'draft_restored');
  });
}

export async function deletePurchaseDraft(env: StoreEnv, id: string): Promise<void> {
  await env.db.transaction(async () => {
    const p = await getRow(env.db, 'purchases', id);
    if (!p) return;
    if (p.status !== 'draft') throw new PurchaseError('Only drafts can be deleted. Cancel a finalized purchase instead.');
    const now = env.clock.now();
    for (const r of await env.db.all<Row>(`SELECT id FROM purchase_items WHERE purchase_id=? AND deleted_at IS NULL`, [id])) {
      await saveRow(env, 'purchase_items', { id: r.id, deleted_at: now }, { inTx: true });
    }
    await saveRow(env, 'purchases', { id, deleted_at: now }, { inTx: true });
    await audit(env, id, 'draft_deleted');
  });
}

// ------------------------------------------------------------------ money owed
export async function paidTotal(db: Db, purchaseId: string): Promise<number> {
  const r = await db.first<{ s: number | null }>(`SELECT SUM(amount_paise) AS s FROM purchase_payments WHERE purchase_id=? AND deleted_at IS NULL`, [purchaseId]);
  return Number(r?.s ?? 0);
}
export async function returnedTotal(db: Db, purchaseId: string): Promise<number> {
  const r = await db.first<{ s: number | null }>(`SELECT SUM(total_paise) AS s FROM purchase_returns WHERE purchase_id=? AND deleted_at IS NULL`, [purchaseId]);
  return Number(r?.s ?? 0);
}

export async function getPurchaseFull(db: Db, id: string): Promise<PurchaseFull | null> {
  const purchase = await getRow(db, 'purchases', id);
  if (!purchase) return null;
  const list = async (t: string, order: string) => (await db.all<Row>(`SELECT * FROM ${t} WHERE purchase_id=? AND deleted_at IS NULL ORDER BY ${order}`, [id])).map((r) => decodeRow(t, r));
  return {
    purchase, items: await list('purchase_items', 'position'), payments: await list('purchase_payments', 'payment_date, created_at'),
    returns: await list('purchase_returns', 'return_date, created_at'), audit: await list('purchase_audit_logs', 'created_at'),
  };
}

export async function purchaseBalance(db: Db, id: string, today: string) {
  const p = await getRow(db, 'purchases', id);
  if (!p) throw new PurchaseError('Purchase not found.');
  const paid = await paidTotal(db, id), returned = await returnedTotal(db, id);
  return { paidPaise: paid, returnedPaise: returned, ...purchasePaymentStatus(Number(p.grand_total_paise), paid, returned, p.due_date as string | null, today) };
}

// ------------------------------------------------------------------ cancel
export async function cancelPurchase(env: StoreEnv, id: string, reason: string): Promise<void> {
  if (!reason.trim()) throw new PurchaseError('Enter a reason for cancelling this purchase.');
  await env.db.transaction(async () => {
    const p = await getRow(env.db, 'purchases', id);
    if (!p) throw new PurchaseError('Purchase not found.');
    if (p.status === 'cancelled') throw new PurchaseError('This purchase is already cancelled.');
    if (p.status === 'draft') throw new PurchaseError('Drafts can be deleted instead of cancelled.');
    if ((await paidTotal(env.db, id)) > 0) throw new PurchaseError('This bill has payments recorded. Void the payments first, then cancel.');
    if ((await returnedTotal(env.db, id)) > 0) throw new PurchaseError('This bill has returns recorded and cannot be cancelled.');
    const now = env.clock.now();
    await saveRow(env, 'purchases', { id, status: 'cancelled', cancelled_at: now, cancel_reason: reason.trim() }, { inTx: true });
    const bought = await env.db.all<Row>(`SELECT id, product_id, quantity_milli FROM stock_movements WHERE purchase_id=? AND movement_type='purchase' AND deleted_at IS NULL`, [id]);
    for (const m of bought) await assertCanRemove(env, String(m.product_id), Number(m.quantity_milli), 'this purchase');
    for (const m of bought) {
      await saveRow(env, 'stock_movements', { id: m.id, deleted_at: now }, { inTx: true });
    }
    await audit(env, id, 'cancelled', { reason: reason.trim() });
  });
}

// ------------------------------------------------------------------ supplier payments
export interface PurchasePaymentInput { purchaseId: string; amountPaise: number; date: string; method: string; reference?: string; notes?: string }

export async function recordPurchasePayment(env: StoreEnv, p: PurchasePaymentInput): Promise<string> {
  return env.db.transaction(async () => {
    const pur = await getRow(env.db, 'purchases', p.purchaseId);
    if (!pur) throw new PurchaseError('Purchase not found.');
    if (pur.status !== 'finalized') throw new PurchaseError('Payments can only be recorded against a finalized purchase.');
    if (!Number.isInteger(p.amountPaise) || p.amountPaise <= 0) throw new PurchaseError('Enter the amount paid.');
    if (!ISO.test(p.date)) throw new PurchaseError('Enter the payment date.');
    const outstanding = Number(pur.grand_total_paise) - (await paidTotal(env.db, p.purchaseId)) - (await returnedTotal(env.db, p.purchaseId));
    if (p.amountPaise > outstanding) {
      throw new PurchaseError(outstanding <= 0
        ? 'This bill is already fully paid.'
        : `This payment is ${formatINR(p.amountPaise - outstanding)} more than the ${formatINR(outstanding)} still payable on this bill.`);
    }
    const row = await saveRow(env, 'purchase_payments', {
      purchase_id: p.purchaseId, supplier_id: pur.supplier_id, payment_date: p.date, amount_paise: p.amountPaise,
      method: p.method, reference: p.reference || null, notes: p.notes || null,
    }, { inTx: true });
    await audit(env, p.purchaseId, 'payment_recorded', { amount_paise: p.amountPaise, method: p.method, reference: p.reference ?? null });
    return row.id as string;
  });
}

export async function voidPurchasePayment(env: StoreEnv, paymentId: string, reason: string): Promise<void> {
  if (!reason.trim()) throw new PurchaseError('Enter a reason for voiding this payment.');
  await env.db.transaction(async () => {
    const pay = await getRow(env.db, 'purchase_payments', paymentId);
    if (!pay || pay.deleted_at) throw new PurchaseError('Payment not found.');
    await saveRow(env, 'purchase_payments', { id: paymentId, deleted_at: env.clock.now() }, { inTx: true });
    await audit(env, pay.purchase_id as string, 'payment_voided', { amount_paise: pay.amount_paise, reason: reason.trim() });
  });
}

// ------------------------------------------------------------------ returns / credit notes
export interface PurchaseReturnInput {
  purchaseId: string;
  date: string;
  reason?: string;
  creditNoteNo?: string;
  lines: { itemId: string; quantityMilli: number }[];
}

export async function recordPurchaseReturn(env: StoreEnv, r: PurchaseReturnInput): Promise<string> {
  return env.db.transaction(async () => {
    const pur = await getRow(env.db, 'purchases', r.purchaseId);
    if (!pur) throw new PurchaseError('Purchase not found.');
    if (pur.status !== 'finalized') throw new PurchaseError('Only a finalized purchase can have a return.');
    if (!ISO.test(r.date)) throw new PurchaseError('Enter the return date.');
    // Two lines for the same item are one return of the combined quantity, so the limit check sees the total.
    const merged = new Map<string, number>();
    for (const l of r.lines) if (l.quantityMilli > 0) merged.set(l.itemId, (merged.get(l.itemId) ?? 0) + l.quantityMilli);
    const lines = [...merged.entries()].map(([itemId, quantityMilli]) => ({ itemId, quantityMilli }));
    if (lines.length === 0) throw new PurchaseError('Enter the quantity being returned.');
    const company = await getRow(env.db, 'companies', await companyIdOf(env));
    const prior = (await env.db.all<Row>(`SELECT items FROM purchase_returns WHERE purchase_id=? AND deleted_at IS NULL`, [r.purchaseId]))
      .flatMap((x) => JSON.parse(String(x.items)) as { itemId: string; quantityMilli: number }[]);

    let taxable = 0, cgst = 0, sgst = 0, igst = 0, itcReversal = 0;
    const stored: Plain[] = [];
    for (const l of lines) {
      const item = await getRow(env.db, 'purchase_items', l.itemId);
      if (!item || item.purchase_id !== r.purchaseId || item.deleted_at) throw new PurchaseError('That item is not on this purchase.');
      const already = prior.filter((x) => x.itemId === l.itemId).reduce((a, x) => a + x.quantityMilli, 0);
      let t;
      try {
        t = proportionalReturn({
          quantityMilli: Number(item.quantity_milli), taxablePaise: Number(item.taxable_paise), cgstBp: Number(item.cgst_bp), sgstBp: Number(item.sgst_bp),
          igstBp: Number(item.igst_bp), itcStatus: item.itc_status as ItcStatus,
        }, l.quantityMilli, already);
      } catch (e) { throw new PurchaseError(`${item.name as string}: ${(e as Error).message}.`); }
      taxable += t.taxablePaise; cgst += t.cgstPaise; sgst += t.sgstPaise; igst += t.igstPaise;
      if (item.itc_status === 'eligible') itcReversal += t.taxPaise;
      stored.push({ itemId: l.itemId, name: item.name, quantityMilli: l.quantityMilli, taxablePaise: t.taxablePaise, taxPaise: t.taxPaise });
      if (await tracksStock(env, company ?? {}, item.product_id as string | null)) {
        await assertCanRemove(env, item.product_id as string, l.quantityMilli, String(item.name));
        await saveRow(env, 'stock_movements', {
          product_id: item.product_id, movement_type: 'purchase_return', quantity_milli: -l.quantityMilli, movement_date: r.date,
          purchase_id: r.purchaseId, notes: `Return to supplier ${(pur.supplier_name as string) ?? ''}`.trim(),
        }, { inTx: true });
      }
    }
    const row = await saveRow(env, 'purchase_returns', {
      purchase_id: r.purchaseId, supplier_id: pur.supplier_id, return_date: r.date, credit_note_no: r.creditNoteNo?.trim() || null, reason: r.reason?.trim() || null,
      taxable_paise: taxable, cgst_paise: cgst, sgst_paise: sgst, igst_paise: igst, total_paise: taxable + cgst + sgst + igst,
      itc_reversal_paise: itcReversal, items: stored,
    }, { inTx: true });
    await audit(env, r.purchaseId, 'return_recorded', { total_paise: taxable + cgst + sgst + igst, credit_note_no: r.creditNoteNo ?? null, itc_reversal_paise: itcReversal });
    return row.id as string;
  });
}

// ------------------------------------------------------------------ ITC classification (allowed after finalizing; audited)
async function refreshItcTotals(env: StoreEnv, purchaseId: string) {
  const rows = await env.db.all<Row>(
    `SELECT itc_status s, SUM(cgst_paise + sgst_paise + igst_paise) t FROM purchase_items WHERE purchase_id=? AND deleted_at IS NULL GROUP BY itc_status`, [purchaseId]);
  const by = (s: string) => Number(rows.find((r) => r.s === s)?.t ?? 0);
  await saveRow(env, 'purchases', { id: purchaseId, itc_eligible_paise: by('eligible'), itc_ineligible_paise: by('ineligible'), itc_pending_paise: by('pending') }, { inTx: true });
}

export async function setItemItc(env: StoreEnv, itemId: string, status: ItcStatus, reason?: string): Promise<void> {
  await env.db.transaction(async () => {
    const item = await getRow(env.db, 'purchase_items', itemId);
    if (!item || item.deleted_at) throw new PurchaseError('Item not found.');
    const pur = await getRow(env.db, 'purchases', item.purchase_id as string);
    if (!pur || pur.status === 'cancelled') throw new PurchaseError('ITC cannot be changed on a cancelled purchase.');
    const tax = Number(item.cgst_paise) + Number(item.sgst_paise) + Number(item.igst_paise);
    if (tax === 0 && status !== 'not_applicable') throw new PurchaseError('No GST was charged on this item, so ITC does not apply.');
    if (tax > 0 && status === 'not_applicable') throw new PurchaseError('GST was charged on this item. Choose eligible, ineligible or pending.');
    if (pur.itc_claim_status === 'claimed' && item.itc_status === 'eligible' && status !== 'eligible') {
      throw new PurchaseError('This bill is marked as claimed. Mark it as not claimed before changing eligible ITC.');
    }
    await saveRow(env, 'purchase_items', { id: itemId, itc_status: status, itc_reason: reason?.trim() || null }, { inTx: true });
    await refreshItcTotals(env, pur.id as string);
    await audit(env, pur.id as string, 'itc_changed', { item: item.name, from: item.itc_status, to: status, reason: reason?.trim() ?? null });
  });
}

export async function setItcClaim(env: StoreEnv, purchaseId: string, claim: { status: 'claimed' | 'not_claimed'; period?: string }): Promise<void> {
  await env.db.transaction(async () => {
    const pur = await getRow(env.db, 'purchases', purchaseId);
    if (!pur || pur.status !== 'finalized') throw new PurchaseError('Only a finalized purchase can be marked claimed.');
    if (claim.status === 'claimed') {
      if (!claim.period || !/^\d{4}-(0[1-9]|1[0-2])$/.test(claim.period)) throw new PurchaseError('Enter the GST return month in which it was claimed (YYYY-MM).');
      if (Number(pur.itc_eligible_paise) <= 0) throw new PurchaseError('There is no eligible ITC on this bill to mark as claimed.');
    }
    await saveRow(env, 'purchases', { id: purchaseId, itc_claim_status: claim.status, itc_claim_period: claim.status === 'claimed' ? claim.period : null }, { inTx: true });
    await audit(env, purchaseId, 'itc_claim_changed', { status: claim.status, period: claim.period ?? null });
  });
}

export async function setReconciliation(env: StoreEnv, purchaseId: string, status: 'unreconciled' | 'matched' | 'mismatch'): Promise<void> {
  await env.db.transaction(async () => {
    const pur = await getRow(env.db, 'purchases', purchaseId);
    if (!pur || pur.status === 'draft') throw new PurchaseError('Purchase not found.');
    await saveRow(env, 'purchases', { id: purchaseId, reconciliation_status: status }, { inTx: true });
    await audit(env, purchaseId, 'reconciliation_changed', { status });
  });
}
