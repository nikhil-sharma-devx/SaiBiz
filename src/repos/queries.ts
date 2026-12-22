import { localDateIso } from '@/domain/localDate';
import type { Db, Row, SqlValue } from '@/db/types';
import { computePaymentStatus, type PaymentStatus } from '@/domain/invoiceCalc';
import { decodeRow, type Plain } from '@/db/rowStore';
import { financialYearOf, financialYearRange, sortByInvoiceNumber } from '@/domain/invoiceNumber';

/** Read-only queries. All data comes from SQLite so every screen works offline. */

const PAID_JOIN = `LEFT JOIN (SELECT invoice_id, SUM(amount_paise) AS paid FROM invoice_payments WHERE deleted_at IS NULL GROUP BY invoice_id) p ON p.invoice_id = i.id`;
const LIVE = `i.deleted_at IS NULL`;

export interface InvoiceListRow {
  id: string; invoice_number: string | null; invoice_date: string; due_date: string | null; buyer_name: string; buyer_id_number: string | null;
  status: 'draft' | 'issued' | 'cancelled'; taxable_paise: number; gst_paise: number; grand_total_paise: number; paid_paise: number;
  outstanding_paise: number; payment_status: PaymentStatus | 'draft' | 'cancelled'; sync_status: string; archived: number; customer_id: string | null;
  invoice_seq: number | null; fiscal_year: string;
}

export type InvoiceSort = 'number' | 'date' | 'customer' | 'total' | 'status';

export interface InvoiceListQuery {
  search?: string;
  status?: 'all' | 'draft' | 'paid' | 'unpaid' | 'partial' | 'overdue' | 'cancelled';
  sort?: InvoiceSort;
  desc?: boolean;
  /** true = only archived, false = only active (default), 'all' = both. Totals use 'all' so archived invoices still count as money owed. */
  archived?: boolean | 'all';
  /** A financial year such as '2026-27'. Leave out for every year. */
  fiscalYear?: string;
  customerId?: string;
  today?: string;
}

const todayStr = () => localDateIso();

function toListRow(r: Row, today: string): InvoiceListRow {
  const grand = Number(r.grand_total_paise);
  const paid = Number(r.paid ?? 0);
  let ps: InvoiceListRow['payment_status'];
  let outstanding = 0;
  if (r.status === 'draft') ps = 'draft';
  else if (r.status === 'cancelled') ps = 'cancelled';
  else { const c = computePaymentStatus(grand, paid, r.due_date as string | null, today); ps = c.status; outstanding = c.outstandingPaise; }
  return {
    id: r.id as string, invoice_number: r.invoice_number as string | null, invoice_date: r.invoice_date as string, due_date: r.due_date as string | null,
    buyer_name: r.buyer_name as string, buyer_id_number: r.buyer_id_number as string | null, status: r.status as InvoiceListRow['status'],
    taxable_paise: Number(r.taxable_paise), gst_paise: Number(r.cgst_paise) + Number(r.sgst_paise) + Number(r.igst_paise),
    grand_total_paise: grand, paid_paise: paid, outstanding_paise: outstanding, payment_status: ps, sync_status: r.sync_status as string,
    archived: Number(r.archived), customer_id: r.customer_id as string | null, invoice_seq: r.invoice_seq as number | null, fiscal_year: r.fiscal_year as string,
  };
}

/** Financial years that have at least one invoice, newest first. */
export async function listInvoiceYears(db: Db): Promise<string[]> {
  return (await db.all<Row>(`SELECT DISTINCT fiscal_year FROM invoices WHERE deleted_at IS NULL ORDER BY fiscal_year DESC`)).map((r) => String(r.fiscal_year));
}

export async function listInvoices(db: Db, q: InvoiceListQuery = {}): Promise<InvoiceListRow[]> {
  const where = [LIVE];
  const params: SqlValue[] = [];
  if (q.archived !== 'all') { where.push('i.archived = ?'); params.push(q.archived ? 1 : 0); }
  if (q.fiscalYear) { where.push('i.fiscal_year = ?'); params.push(q.fiscalYear); }
  if (q.customerId) { where.push('i.customer_id = ?'); params.push(q.customerId); }
  if (q.search?.trim()) {
    const like = `%${q.search.trim()}%`;
    where.push(`(i.invoice_number LIKE ? OR i.buyer_name LIKE ? OR i.buyer_id_number LIKE ? OR i.invoice_date LIKE ? OR i.buyer_phone LIKE ? OR i.challan_no LIKE ?
      OR EXISTS (SELECT 1 FROM invoice_items it WHERE it.invoice_id = i.id AND it.deleted_at IS NULL AND it.name LIKE ?)
      OR EXISTS (SELECT 1 FROM invoice_payments pp WHERE pp.invoice_id = i.id AND pp.deleted_at IS NULL AND pp.reference LIKE ?))`);
    params.push(like, like, like, like, like, like, like, like);
  }
  const rows = await db.all<Row>(`SELECT i.*, p.paid FROM invoices i ${PAID_JOIN} WHERE ${where.join(' AND ')}`, params);
  const today = q.today ?? todayStr();
  let list = rows.map((r) => toListRow(r, today));
  const st = q.status ?? 'all';
  if (st === 'draft') list = list.filter((x) => x.status === 'draft');
  else if (st === 'cancelled') list = list.filter((x) => x.status === 'cancelled');
  else if (st !== 'all') list = list.filter((x) => x.payment_status === st);

  const dir = q.desc === false ? 1 : -1;
  const sort = q.sort ?? 'date';
  if (sort === 'number') {
    return sortByInvoiceNumber(list, (r) => ({ fiscalYear: r.fiscal_year, series: '', seq: r.invoice_seq, number: r.invoice_number }), q.desc !== false);
  }
  list.sort((a, b) => {
    let c = 0;
    switch (sort) {
      case 'customer': c = a.buyer_name.localeCompare(b.buyer_name); break;
      case 'total': c = a.grand_total_paise - b.grand_total_paise; break;
      case 'status': c = a.payment_status.localeCompare(b.payment_status); break;
      default: c = a.invoice_date.localeCompare(b.invoice_date) || (a.invoice_seq ?? 0) - (b.invoice_seq ?? 0);
    }
    return c * dir;
  });
  return list;
}

// ------------------------------------------------------------------ dashboard
export interface DashboardStats {
  totalInvoices: number; todayInvoices: number; monthInvoices: number;
  billedPaise: number; taxablePaise: number; gstPaise: number;
  pendingPaise: number; paidCount: number; unpaidCount: number; partialCount: number; overdueCount: number;
  pendingSync: number; monthly: { label: string; month: string; totalPaise: number }[]; recent: InvoiceListRow[];
}

export async function dashboardStats(db: Db, today = todayStr()): Promise<DashboardStats> {
  const all = (await listInvoices(db, { today, archived: 'all' })).filter((x) => x.status === 'issued');
  const month = today.slice(0, 7);
  const s: DashboardStats = {
    totalInvoices: all.length, todayInvoices: all.filter((x) => x.invoice_date === today).length,
    monthInvoices: all.filter((x) => x.invoice_date.startsWith(month)).length,
    billedPaise: 0, taxablePaise: 0, gstPaise: 0, pendingPaise: 0, paidCount: 0, unpaidCount: 0, partialCount: 0, overdueCount: 0,
    pendingSync: 0, monthly: [], recent: [],
  };
  for (const x of all) {
    s.billedPaise += x.grand_total_paise; s.taxablePaise += x.taxable_paise; s.gstPaise += x.gst_paise; s.pendingPaise += x.outstanding_paise;
    if (x.payment_status === 'paid') s.paidCount++;
    else if (x.payment_status === 'partial') s.partialCount++;
    else if (x.payment_status === 'overdue') s.overdueCount++;
    else s.unpaidCount++;
  }
  // Current financial year, April..March
  const fy = financialYearRange(financialYearOf(today));
  const start = Number(fy.from.slice(0, 4));
  const names = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];
  s.monthly = names.map((label, n) => {
    const m = ((3 + n) % 12) + 1;
    const y = m >= 4 ? start : start + 1;
    const key = `${y}-${String(m).padStart(2, '0')}`;
    return { label, month: key, totalPaise: all.filter((x) => x.invoice_date.startsWith(key)).reduce((a, x) => a + x.grand_total_paise, 0) };
  });
  s.pendingSync = (await db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM sync_queue WHERE status IN ('pending','syncing','failed')`))?.n ?? 0;
  s.recent = (await listInvoices(db, { today, sort: 'date' })).slice(0, 5);
  return s;
}

// ------------------------------------------------------------------ customers
export interface CustomerRow extends Plain {
  billed_paise: number; paid_paise: number; outstanding_paise: number; invoice_count: number;
}

export async function listCustomers(db: Db, search = '', includeArchived = false): Promise<CustomerRow[]> {
  const like = `%${search.trim()}%`;
  const rows = await db.all<Row>(
    `SELECT c.*, COALESCE(t.billed,0) AS billed, COALESCE(t.cnt,0) AS cnt, COALESCE(t.paid,0) AS paid
       FROM customers c
       LEFT JOIN (SELECT i.customer_id, SUM(i.grand_total_paise) billed, COUNT(*) cnt,
                         SUM(COALESCE(p.paid,0)) paid
                    FROM invoices i ${PAID_JOIN}
                   WHERE i.status='issued' AND ${LIVE} GROUP BY i.customer_id) t ON t.customer_id = c.id
      WHERE c.deleted_at IS NULL ${includeArchived ? '' : 'AND c.archived = 0'}
        AND (c.name LIKE ? OR c.phone LIKE ? OR c.id_number LIKE ?)
      ORDER BY c.name COLLATE NOCASE`, [like, like, like]);
  return rows.map((r) => ({
    ...decodeRow('customers', r), billed_paise: Number(r.billed), paid_paise: Number(r.paid),
    outstanding_paise: Number(r.billed) - Number(r.paid), invoice_count: Number(r.cnt),
  }));
}

export interface LedgerEntry { date: string; description: string; debit: number; credit: number; balance: number; kind: 'opening' | 'invoice' | 'payment'; ref?: string }

/** Chronological statement computed from real invoice + payment records. */
export async function customerLedger(db: Db, customerId: string, from?: string, to?: string): Promise<{ entries: LedgerEntry[]; closing: number; opening: number }> {
  const inv = await db.all<Row>(`SELECT id, invoice_number, invoice_date, grand_total_paise FROM invoices WHERE customer_id=? AND status='issued' AND deleted_at IS NULL`, [customerId]);
  const pay = await db.all<Row>(
    `SELECT p.id, p.payment_date, p.amount_paise, p.method, p.reference, i.invoice_number FROM invoice_payments p JOIN invoices i ON i.id=p.invoice_id
      WHERE i.customer_id=? AND i.status='issued' AND p.deleted_at IS NULL`, [customerId]);
  type Ev = { date: string; order: number; description: string; debit: number; credit: number; kind: 'invoice' | 'payment'; ref: string };
  const events: Ev[] = [
    ...inv.map((r) => ({ date: r.invoice_date as string, order: 0, description: `Invoice ${r.invoice_number}`, debit: Number(r.grand_total_paise), credit: 0, kind: 'invoice' as const, ref: r.id as string })),
    ...pay.map((r) => ({ date: r.payment_date as string, order: 1, description: `Payment (${r.method})${r.reference ? ` ${r.reference}` : ''} – ${r.invoice_number}`, debit: 0, credit: Number(r.amount_paise), kind: 'payment' as const, ref: r.id as string })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
  let bal = 0;
  const entries: LedgerEntry[] = [];
  let opening = 0;
  for (const e of events) {
    if (from && e.date < from) { bal += e.debit - e.credit; opening = bal; continue; }
    if (to && e.date > to) continue;
    if (entries.length === 0 && from) entries.push({ date: from, description: 'Opening balance', debit: 0, credit: 0, balance: opening, kind: 'opening' });
    bal += e.debit - e.credit;
    entries.push({ date: e.date, description: e.description, debit: e.debit, credit: e.credit, balance: bal, kind: e.kind, ref: e.ref });
  }
  if (entries.length === 0 && from) entries.push({ date: from, description: 'Opening balance', debit: 0, credit: 0, balance: opening, kind: 'opening' });
  return { entries, closing: entries.length ? entries[entries.length - 1]!.balance : bal, opening };
}

// ------------------------------------------------------------------ products
export const listProducts = async (db: Db, search = '', activeOnly = false): Promise<Plain[]> =>
  (await db.all<Row>(`SELECT * FROM products WHERE deleted_at IS NULL ${activeOnly ? 'AND is_active=1' : ''} AND name LIKE ? ORDER BY name COLLATE NOCASE`, [`%${search.trim()}%`])).map((r) => decodeRow('products', r));

// ------------------------------------------------------------------ payments
export async function listPayments(db: Db, from?: string, to?: string): Promise<(Plain & { invoice_number: string; buyer_name: string })[]> {
  const rows = await db.all<Row>(
    `SELECT p.*, i.invoice_number, i.buyer_name FROM invoice_payments p JOIN invoices i ON i.id = p.invoice_id
      WHERE p.deleted_at IS NULL AND i.deleted_at IS NULL AND i.status = 'issued' ${from ? 'AND p.payment_date >= ?' : ''} ${to ? 'AND p.payment_date <= ?' : ''} ORDER BY p.payment_date DESC, p.created_at DESC`,
    [from, to].filter(Boolean) as string[]);
  return rows.map((r) => ({ ...decodeRow('invoice_payments', r), invoice_number: r.invoice_number as string, buyer_name: r.buyer_name as string }));
}

export async function receivables(db: Db, today = todayStr()) {
  const list = (await listInvoices(db, { today, archived: 'all' })).filter((x) => x.status === 'issued');
  const byCustomer = new Map<string, { name: string; outstanding: number; overdue: number }>();
  let billed = 0, received = 0, outstanding = 0;
  for (const x of list) {
    billed += x.grand_total_paise; received += x.paid_paise; outstanding += x.outstanding_paise;
    if (x.outstanding_paise > 0) {
      const k = x.customer_id ?? x.buyer_name;
      const e = byCustomer.get(k) ?? { name: x.buyer_name, outstanding: 0, overdue: 0 };
      e.outstanding += x.outstanding_paise;
      if (x.payment_status === 'overdue') e.overdue += x.outstanding_paise;
      byCustomer.set(k, e);
    }
  }
  return {
    billed, received, outstanding,
    overdueInvoices: list.filter((x) => x.payment_status === 'overdue'),
    customers: [...byCustomer.entries()].map(([id, v]) => ({ id, ...v })).sort((a, b) => b.outstanding - a.outstanding),
  };
}

// ------------------------------------------------------------------ reports
export interface ReportRange { from: string; to: string }
const ISSUED_IN_RANGE = `i.status='issued' AND ${LIVE} AND i.invoice_date >= ? AND i.invoice_date <= ?`;

export type SalesGroup = 'day' | 'week' | 'month' | 'quarter' | 'year';

export async function salesReport(db: Db, r: ReportRange, group: SalesGroup) {
  const rows = await db.all<Row>(`SELECT i.invoice_date d, i.taxable_paise t, i.cgst_paise + i.sgst_paise + i.igst_paise g, i.grand_total_paise gt FROM invoices i WHERE ${ISSUED_IN_RANGE}`, [r.from, r.to]);
  const key = (d: string): string => {
    if (group === 'day') return d;
    if (group === 'month') return d.slice(0, 7);
    if (group === 'year') return financialYearOf(d);
    if (group === 'quarter') { const m = Number(d.slice(5, 7)); const fy = financialYearOf(d); return `${fy} Q${m >= 4 && m <= 6 ? 1 : m >= 7 && m <= 9 ? 2 : m >= 10 ? 3 : 4}`; }
    const t = new Date(`${d}T00:00:00Z`); const dow = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - dow); return `Week of ${t.toISOString().slice(0, 10)}`;
  };
  const m = new Map<string, { period: string; count: number; taxable: number; gst: number; total: number }>();
  for (const x of rows) {
    const k = key(x.d as string);
    const e = m.get(k) ?? { period: k, count: 0, taxable: 0, gst: 0, total: 0 };
    e.count++; e.taxable += Number(x.t); e.gst += Number(x.g); e.total += Number(x.gt);
    m.set(k, e);
  }
  return [...m.values()].sort((a, b) => a.period.localeCompare(b.period));
}

export const gstRateReport = async (db: Db, r: ReportRange) =>
  (await db.all<Row>(
    `SELECT s.gst_rate_bp rate, SUM(s.taxable_paise) taxable, SUM(s.cgst_paise) cgst, SUM(s.sgst_paise) sgst, SUM(s.igst_paise) igst
       FROM invoice_tax_summary s JOIN invoices i ON i.id = s.invoice_id
      WHERE s.deleted_at IS NULL AND ${ISSUED_IN_RANGE} GROUP BY s.gst_rate_bp ORDER BY s.gst_rate_bp`, [r.from, r.to]))
    .map((x) => ({ rate: Number(x.rate), taxable: Number(x.taxable), cgst: Number(x.cgst), sgst: Number(x.sgst), igst: Number(x.igst) }));

export const hsnReport = async (db: Db, r: ReportRange) =>
  (await db.all<Row>(
    `SELECT COALESCE(NULLIF(it.hsn,''),'(none)') hsn, SUM(it.quantity_milli) qty, SUM(it.taxable_paise) taxable,
            SUM(it.cgst_paise + it.sgst_paise + it.igst_paise) tax
       FROM invoice_items it JOIN invoices i ON i.id = it.invoice_id
      WHERE it.deleted_at IS NULL AND ${ISSUED_IN_RANGE} GROUP BY 1 ORDER BY taxable DESC`, [r.from, r.to]))
    .map((x) => ({ hsn: x.hsn as string, qtyMilli: Number(x.qty), taxable: Number(x.taxable), tax: Number(x.tax) }));

export const customerSalesReport = async (db: Db, r: ReportRange) =>
  (await db.all<Row>(
    `SELECT i.buyer_name name, COUNT(*) cnt, SUM(i.grand_total_paise) total, SUM(i.taxable_paise) taxable FROM invoices i
      WHERE ${ISSUED_IN_RANGE} GROUP BY COALESCE(i.customer_id, i.buyer_name), i.buyer_name ORDER BY total DESC`, [r.from, r.to]))
    .map((x) => ({ name: x.name as string, count: Number(x.cnt), total: Number(x.total), taxable: Number(x.taxable) }));

export const productSalesReport = async (db: Db, r: ReportRange) =>
  (await db.all<Row>(
    `SELECT it.name name, it.uom uom, SUM(it.quantity_milli) qty, SUM(it.taxable_paise) revenue FROM invoice_items it JOIN invoices i ON i.id = it.invoice_id
      WHERE it.deleted_at IS NULL AND ${ISSUED_IN_RANGE} GROUP BY it.name, it.uom ORDER BY revenue DESC`, [r.from, r.to]))
    .map((x) => ({ name: x.name as string, uom: x.uom as string, qtyMilli: Number(x.qty), revenue: Number(x.revenue),
      avgRatePaise: Number(x.qty) ? Math.round((Number(x.revenue) * 1000) / Number(x.qty)) : 0 }));

export const paymentMethodReport = async (db: Db, r: ReportRange) =>
  (await db.all<Row>(
    `SELECT p.method method, COUNT(*) cnt, SUM(p.amount_paise) total FROM invoice_payments p JOIN invoices i ON i.id=p.invoice_id
      WHERE p.deleted_at IS NULL AND i.deleted_at IS NULL AND i.status='issued' AND p.payment_date >= ? AND p.payment_date <= ? GROUP BY p.method ORDER BY total DESC`, [r.from, r.to]))
    .map((x) => ({ method: x.method as string, count: Number(x.cnt), total: Number(x.total) }));

// ------------------------------------------------------------------ expenses & inventory
export const listExpenses = async (db: Db, r?: ReportRange): Promise<Plain[]> =>
  (await db.all<Row>(`SELECT * FROM expenses WHERE deleted_at IS NULL ${r ? 'AND expense_date >= ? AND expense_date <= ?' : ''} ORDER BY expense_date DESC, created_at DESC`, r ? [r.from, r.to] : []))
    .map((x) => decodeRow('expenses', x));

export const expenseByCategory = async (db: Db, r: ReportRange) =>
  (await db.all<Row>(`SELECT category, COUNT(*) cnt, SUM(amount_paise) total FROM expenses WHERE deleted_at IS NULL AND expense_date >= ? AND expense_date <= ? GROUP BY category ORDER BY total DESC`, [r.from, r.to]))
    .map((x) => ({ category: x.category as string, count: Number(x.cnt), total: Number(x.total) }));

/** Auditable stock ledger totals per tracked product. Available = opening + production + purchases + returns +/- adjustments - sales - consumption. */
export async function stockLevels(db: Db) {
  const sum = (types: string[]) => `COALESCE(SUM(CASE WHEN m.movement_type IN (${types.map((x) => `'${x}'`).join(',')}) THEN m.quantity_milli END),0)`;
  const rows = await db.all<Row>(
    `SELECT p.id, p.name, p.uom,
            ${sum(['opening'])} opening, ${sum(['production'])} produced, ${sum(['purchase'])} purchased,
            ${sum(['purchase_return'])} purchase_returned, ${sum(['sales_return', 'sale_reversal'])} sales_returned,
            COALESCE(SUM(CASE WHEN m.movement_type='sale' THEN -m.quantity_milli END),0) sold,
            COALESCE(SUM(CASE WHEN m.movement_type='consumption' THEN -m.quantity_milli END),0) consumed,
            ${sum(['adjustment', 'correction', 'manual_in', 'manual_out', 'damaged'])} adjusted, COALESCE(SUM(m.quantity_milli),0) remaining
       FROM products p LEFT JOIN stock_movements m ON m.product_id = p.id AND m.deleted_at IS NULL
      WHERE p.deleted_at IS NULL AND p.track_inventory = 1 GROUP BY p.id ORDER BY p.name COLLATE NOCASE`);
  return rows.map((x) => ({
    id: x.id as string, name: x.name as string, uom: x.uom as string,
    openingMilli: Number(x.opening), producedMilli: Number(x.produced), purchasedMilli: Number(x.purchased),
    purchaseReturnedMilli: Number(x.purchase_returned), salesReturnedMilli: Number(x.sales_returned),
    soldMilli: Number(x.sold), consumedMilli: Number(x.consumed), adjustedMilli: Number(x.adjusted), remainingMilli: Number(x.remaining),
  }));
}

export interface StockMovementRow {
  id: string; product_id: string; product_name: string; uom: string; movement_type: string; quantity_milli: number;
  movement_date: string; notes: string | null; invoice_id: string | null; purchase_id: string | null; source_key: string | null;
}

/** Day-wise stock log, newest first. */
export async function listStockMovements(db: Db, from?: string, to?: string): Promise<StockMovementRow[]> {
  const args = [from, to].filter(Boolean) as string[];
  const rows = await db.all<Row>(
    `SELECT m.id, m.product_id, p.name AS product_name, p.uom, m.movement_type, m.quantity_milli, m.movement_date, m.notes, m.invoice_id, m.purchase_id, m.source_key
       FROM stock_movements m JOIN products p ON p.id = m.product_id
      WHERE m.deleted_at IS NULL ${from ? 'AND m.movement_date >= ?' : ''} ${to ? 'AND m.movement_date <= ?' : ''}
      ORDER BY m.movement_date DESC, m.created_at DESC`, args);
  return rows.map((r) => ({
    id: r.id as string, product_id: r.product_id as string, product_name: r.product_name as string, uom: r.uom as string,
    movement_type: r.movement_type as string, quantity_milli: Number(r.quantity_milli), movement_date: r.movement_date as string,
    notes: (r.notes as string) ?? null, invoice_id: (r.invoice_id as string) ?? null, purchase_id: (r.purchase_id as string) ?? null, source_key: (r.source_key as string) ?? null,
  }));
}

// ------------------------------------------------------------------ global search
export async function globalSearch(db: Db, term: string) {
  const t = term.trim();
  if (t.length < 2) return { invoices: [] as InvoiceListRow[], customers: [] as CustomerRow[], payments: [] as Plain[] };
  const like = `%${t}%`;
  const payments: Plain[] = (await db.all<Row>(
    `SELECT p.*, i.invoice_number, i.buyer_name FROM invoice_payments p JOIN invoices i ON i.id=p.invoice_id WHERE p.deleted_at IS NULL AND i.deleted_at IS NULL AND i.status='issued' AND (p.reference LIKE ? OR p.notes LIKE ?) LIMIT 20`, [like, like]))
    .map((x) => ({ ...decodeRow('invoice_payments', x), invoice_number: x.invoice_number, buyer_name: x.buyer_name }));
  return { invoices: (await listInvoices(db, { search: t })).slice(0, 30), customers: (await listCustomers(db, t)).slice(0, 20), payments };
}
