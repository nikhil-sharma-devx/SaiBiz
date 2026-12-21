import { localDateIso } from '@/domain/localDate';
import type { Db, Row, SqlValue } from '@/db/types';
import { decodeRow, type Plain } from '@/db/rowStore';
import { purchasePaymentStatus, type ItcStatus, type PurchasePaymentStatus } from '@/domain/purchaseCalc';
import { sortByInvoiceNumber } from '@/domain/invoiceNumber';

const todayStr = () => localDateIso();
export interface Range { from: string; to: string }

export interface PurchaseRow extends Plain {
  paid_paise: number; returned_paise: number; outstanding_paise: number; overpaid_paise: number;
  payment_status: PurchasePaymentStatus; sync_status: string;
}

export interface PurchaseListQuery {
  range?: Range;
  supplierId?: string;
  gstin?: string;
  search?: string;
  paymentStatus?: PurchasePaymentStatus | 'all';
  /** Filters on the bill's ITC position. */
  itc?: 'eligible' | 'ineligible' | 'pending' | 'claimed' | 'all';
  includeDrafts?: boolean;
  includeCancelled?: boolean;
  /** true = only archived, false = only active (default), 'all' = both. Totals use 'all'. */
  archived?: boolean | 'all';
  sort?: 'date' | 'supplier' | 'total' | 'bill';
  desc?: boolean;
  today?: string;
}

const PAY_JOIN = `
  LEFT JOIN (SELECT purchase_id, SUM(amount_paise) s FROM purchase_payments WHERE deleted_at IS NULL GROUP BY purchase_id) pay ON pay.purchase_id = p.id
  LEFT JOIN (SELECT purchase_id, SUM(total_paise) s FROM purchase_returns WHERE deleted_at IS NULL GROUP BY purchase_id) ret ON ret.purchase_id = p.id`;

function toRow(r: Row, today: string): PurchaseRow {
  const p = decodeRow('purchases', r);
  const paid = Number(r.paid ?? 0), returned = Number(r.returned ?? 0);
  const st = purchasePaymentStatus(Number(p.grand_total_paise), paid, returned, p.due_date as string | null, today);
  return { ...p, sync_status: String(r.sync_status), paid_paise: paid, returned_paise: returned, outstanding_paise: p.status === 'finalized' ? st.outstandingPaise : 0, overpaid_paise: st.overpaidPaise, payment_status: st.status };
}

/** The purchase register: one row per supplier bill with amounts, payment and ITC position. */
export async function listPurchases(db: Db, q: PurchaseListQuery = {}): Promise<PurchaseRow[]> {
  const where = [`p.deleted_at IS NULL`];
  const params: SqlValue[] = [];
  if (q.archived !== 'all') { where.push('p.archived = ?'); params.push(q.archived ? 1 : 0); }
  const statuses = ['finalized', ...(q.includeDrafts ? ['draft'] : []), ...(q.includeCancelled ? ['cancelled'] : [])];
  where.push(`p.status IN (${statuses.map(() => '?').join(',')})`); params.push(...statuses);
  if (q.range) { where.push(`p.purchase_date >= ? AND p.purchase_date <= ?`); params.push(q.range.from, q.range.to); }
  if (q.supplierId) { where.push(`p.supplier_id = ?`); params.push(q.supplierId); }
  if (q.gstin?.trim()) { where.push(`p.supplier_gstin = ?`); params.push(q.gstin.trim().toUpperCase()); }
  if (q.search?.trim()) {
    const like = `%${q.search.trim()}%`;
    where.push(`(p.supplier_invoice_no LIKE ? OR p.supplier_name LIKE ? OR p.supplier_gstin LIKE ? OR p.notes LIKE ?
      OR EXISTS (SELECT 1 FROM purchase_items i WHERE i.purchase_id = p.id AND i.deleted_at IS NULL AND i.name LIKE ?))`);
    params.push(like, like, like, like, like);
  }
  if (q.itc === 'eligible') where.push(`p.itc_eligible_paise > 0`);
  else if (q.itc === 'ineligible') where.push(`p.itc_ineligible_paise > 0`);
  else if (q.itc === 'pending') where.push(`p.itc_pending_paise > 0`);
  else if (q.itc === 'claimed') where.push(`p.itc_claim_status = 'claimed'`);

  const rows = await db.all<Row>(
    `SELECT p.*, pay.s AS paid, ret.s AS returned FROM purchases p ${PAY_JOIN} WHERE ${where.join(' AND ')}`, params);
  const today = q.today ?? todayStr();
  let list = rows.map((r) => toRow(r, today));
  if (q.paymentStatus && q.paymentStatus !== 'all') list = list.filter((x) => x.status === 'finalized' && x.payment_status === q.paymentStatus);

  const dir = q.desc === false ? 1 : -1;
  switch (q.sort ?? 'date') {
    case 'bill':
      // Supplier bill numbers are free text; "10" must sort after "9".
      return sortByInvoiceNumber(list, (r) => ({ fiscalYear: '', series: '', seq: null, number: (r.supplier_invoice_no as string | null) ?? '' }), q.desc !== false);
    case 'supplier': list.sort((a, b) => String(a.supplier_name).localeCompare(String(b.supplier_name)) * dir); break;
    case 'total': list.sort((a, b) => (Number(a.grand_total_paise) - Number(b.grand_total_paise)) * dir); break;
    default: list.sort((a, b) => (String(a.purchase_date).localeCompare(String(b.purchase_date)) || String(a.created_at).localeCompare(String(b.created_at))) * dir);
  }
  return list;
}

export interface SupplierBalance {
  id: string; name: string; gstin: string | null;
  purchasedPaise: number; paidPaise: number; returnedPaise: number; outstandingPaise: number; overduePaise: number; billCount: number;
}

/** What is owed to each supplier. A negative outstanding means the supplier owes you credit (e.g. a return after full payment). */
export async function supplierBalances(db: Db, today = todayStr(), includeSettled = false): Promise<SupplierBalance[]> {
  const bills = await listPurchases(db, { today, archived: 'all' });
  const by = new Map<string, SupplierBalance>();
  for (const b of bills) {
    const id = String(b.supplier_id ?? '');
    const cur = by.get(id) ?? { id, name: String(b.supplier_name), gstin: (b.supplier_gstin as string | null) ?? null, purchasedPaise: 0, paidPaise: 0, returnedPaise: 0, outstandingPaise: 0, overduePaise: 0, billCount: 0 };
    cur.purchasedPaise += Number(b.grand_total_paise); cur.paidPaise += b.paid_paise; cur.returnedPaise += b.returned_paise;
    cur.outstandingPaise += Number(b.grand_total_paise) - b.paid_paise - b.returned_paise;
    if (b.payment_status === 'overdue') cur.overduePaise += b.outstanding_paise;
    cur.billCount += 1;
    by.set(id, cur);
  }
  return [...by.values()].filter((s) => includeSettled || s.outstandingPaise !== 0).sort((a, b) => b.outstandingPaise - a.outstandingPaise);
}

export async function payablesSummary(db: Db, today = todayStr()) {
  const bills = await listPurchases(db, { today, archived: 'all' });
  const outstanding = bills.reduce((a, b) => a + b.outstanding_paise, 0);
  const overdue = bills.filter((b) => b.payment_status === 'overdue');
  return {
    purchasedPaise: bills.reduce((a, b) => a + Number(b.grand_total_paise), 0),
    paidPaise: bills.reduce((a, b) => a + b.paid_paise, 0),
    outstandingPaise: outstanding,
    overdueBills: overdue,
  };
}

export interface LedgerEntry { date: string; order: number; description: string; /** you paid / credit received */ debit: number; /** you owe more */ credit: number; balance: number; kind: 'purchase' | 'payment' | 'return'; ref: string }

/** Supplier statement. Balance = what you owe the supplier (credit increases it, payments and returns reduce it). */
export async function supplierLedger(db: Db, supplierId: string, from: string, to: string): Promise<{ opening: number; entries: LedgerEntry[]; closing: number }> {
  const pur = await db.all<Row>(`SELECT id, purchase_date, supplier_invoice_no, grand_total_paise FROM purchases WHERE supplier_id=? AND status='finalized' AND deleted_at IS NULL`, [supplierId]);
  const pay = await db.all<Row>(
    `SELECT pp.id, pp.payment_date, pp.amount_paise, pp.method, pp.reference, p.supplier_invoice_no FROM purchase_payments pp JOIN purchases p ON p.id = pp.purchase_id
      WHERE p.supplier_id=? AND p.status='finalized' AND pp.deleted_at IS NULL AND p.deleted_at IS NULL`, [supplierId]);
  const ret = await db.all<Row>(
    `SELECT r.id, r.return_date, r.total_paise, r.credit_note_no, p.supplier_invoice_no FROM purchase_returns r JOIN purchases p ON p.id = r.purchase_id
      WHERE p.supplier_id=? AND p.status='finalized' AND r.deleted_at IS NULL AND p.deleted_at IS NULL`, [supplierId]);
  type Raw = Omit<LedgerEntry, 'balance'>;
  const all: Raw[] = [
    ...pur.map((r): Raw => ({ date: r.purchase_date as string, order: 0, description: `Bill ${r.supplier_invoice_no ?? '(no number)'}`, debit: 0, credit: Number(r.grand_total_paise), kind: 'purchase', ref: r.id as string })),
    ...pay.map((r): Raw => ({ date: r.payment_date as string, order: 1, description: `Payment (${r.method})${r.reference ? ` ${r.reference}` : ''} – bill ${r.supplier_invoice_no ?? ''}`.trim(), debit: Number(r.amount_paise), credit: 0, kind: 'payment', ref: r.id as string })),
    ...ret.map((r): Raw => ({ date: r.return_date as string, order: 1, description: `Return${r.credit_note_no ? ` (credit note ${r.credit_note_no})` : ''} – bill ${r.supplier_invoice_no ?? ''}`.trim(), debit: Number(r.total_paise), credit: 0, kind: 'return', ref: r.id as string })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
  const opening = all.filter((e) => e.date < from).reduce((a, e) => a + e.credit - e.debit, 0);
  let bal = opening;
  const entries = all.filter((e) => e.date >= from && e.date <= to).map((e) => { bal += e.credit - e.debit; return { ...e, balance: bal }; });
  return { opening, entries, closing: bal };
}

// ------------------------------------------------------------------ GST: both sides
export interface Heads { cgstPaise: number; sgstPaise: number; igstPaise: number; totalPaise: number }
const heads = (c = 0, s = 0, i = 0): Heads => ({ cgstPaise: c, sgstPaise: s, igstPaise: i, totalPaise: c + s + i });

export interface GstPosition {
  range: Range;
  output: Heads & { taxablePaise: number; invoiceCount: number };
  input: Record<ItcStatus, Heads> & { taxablePaise: number; billCount: number; totalPaise: number };
  /** Credit notes from purchase returns in the period. */
  returns: { taxPaise: number; itcReversalPaise: number };
  /** Eligible input tax credit after reversals for returned goods. */
  eligibleItcNetPaise: number;
  /** Output tax minus eligible ITC. Positive = indicative tax payable, negative = indicative excess credit. NOT a filing figure. */
  netPositionPaise: number;
}

export async function gstPosition(db: Db, range: Range): Promise<GstPosition> {
  const out = await db.first<Row>(
    `SELECT COALESCE(SUM(cgst_paise),0) c, COALESCE(SUM(sgst_paise),0) s, COALESCE(SUM(igst_paise),0) i, COALESCE(SUM(taxable_paise),0) t, COUNT(*) n
       FROM invoices WHERE status='issued' AND deleted_at IS NULL AND invoice_date >= ? AND invoice_date <= ?`, [range.from, range.to]);
  const inp = await db.all<Row>(
    `SELECT i.itc_status st, COALESCE(SUM(i.cgst_paise),0) c, COALESCE(SUM(i.sgst_paise),0) s, COALESCE(SUM(i.igst_paise),0) g, COALESCE(SUM(i.taxable_paise),0) t
       FROM purchase_items i JOIN purchases p ON p.id = i.purchase_id
      WHERE p.status='finalized' AND p.deleted_at IS NULL AND i.deleted_at IS NULL AND p.purchase_date >= ? AND p.purchase_date <= ? GROUP BY i.itc_status`, [range.from, range.to]);
  const bills = await db.first<Row>(`SELECT COUNT(*) n FROM purchases WHERE status='finalized' AND deleted_at IS NULL AND purchase_date >= ? AND purchase_date <= ?`, [range.from, range.to]);
  const rets = await db.first<Row>(
    `SELECT COALESCE(SUM(r.cgst_paise + r.sgst_paise + r.igst_paise),0) tax, COALESCE(SUM(r.itc_reversal_paise),0) itc
       FROM purchase_returns r JOIN purchases p ON p.id = r.purchase_id
      WHERE p.status='finalized' AND p.deleted_at IS NULL AND r.deleted_at IS NULL AND r.return_date >= ? AND r.return_date <= ?`, [range.from, range.to]);

  const of = (s: string) => { const r = inp.find((x) => x.st === s); return heads(Number(r?.c ?? 0), Number(r?.s ?? 0), Number(r?.g ?? 0)); };
  const input = { eligible: of('eligible'), ineligible: of('ineligible'), pending: of('pending'), not_applicable: of('not_applicable') };
  const inputTotal = input.eligible.totalPaise + input.ineligible.totalPaise + input.pending.totalPaise + input.not_applicable.totalPaise;
  const output = { ...heads(Number(out?.c ?? 0), Number(out?.s ?? 0), Number(out?.i ?? 0)), taxablePaise: Number(out?.t ?? 0), invoiceCount: Number(out?.n ?? 0) };
  const itcReversalPaise = Number(rets?.itc ?? 0);
  const eligibleNet = input.eligible.totalPaise - itcReversalPaise;
  return {
    range, output,
    input: { ...input, taxablePaise: inp.reduce((a, r) => a + Number(r.t), 0), billCount: Number(bills?.n ?? 0), totalPaise: inputTotal },
    returns: { taxPaise: Number(rets?.tax ?? 0), itcReversalPaise },
    eligibleItcNetPaise: eligibleNet, netPositionPaise: output.totalPaise - eligibleNet,
  };
}
