import type { Db, Row, SqlValue } from '@/db/types';
import { getInvoiceFull, type InvoiceFull } from '@/services/invoiceService';
import { decodeRow, type Plain } from '@/db/rowStore';
import { sortInvoicesAscending } from './invoiceHtml';

export interface ExportFilter {
  from?: string;
  to?: string;
  fiscalYear?: string;
  /** Inclusive numeric sequence range within the filtered FY/series. */
  seqFrom?: number;
  seqTo?: number;
  invoiceIds?: string[];
  customerId?: string;
  includeCancelled?: boolean;
}

export interface ExportSummary {
  count: number;
  taxablePaise: number;
  gstPaise: number;
  totalPaise: number;
  paidPaise: number;
  outstandingPaise: number;
}

/** Issued invoices (never drafts) matching the filter, ascending by invoice number. */
export async function queryExportInvoices(db: Db, f: ExportFilter, today?: string): Promise<InvoiceFull[]> {
  const where: string[] = [`status IN (${f.includeCancelled ? `'issued','cancelled'` : `'issued'`})`, 'deleted_at IS NULL', 'archived IN (0,1)'];
  const params: SqlValue[] = [];
  if (f.from) { where.push('invoice_date >= ?'); params.push(f.from); }
  if (f.to) { where.push('invoice_date <= ?'); params.push(f.to); }
  if (f.fiscalYear) { where.push('fiscal_year = ?'); params.push(f.fiscalYear); }
  if (f.seqFrom != null) { where.push('invoice_seq >= ?'); params.push(f.seqFrom); }
  if (f.seqTo != null) { where.push('invoice_seq <= ?'); params.push(f.seqTo); }
  if (f.customerId) { where.push('customer_id = ?'); params.push(f.customerId); }
  if (f.invoiceIds) {
    if (f.invoiceIds.length === 0) return [];
    where.push(`id IN (${f.invoiceIds.map(() => '?').join(',')})`);
    params.push(...f.invoiceIds);
  }
  const rows = await db.all<Row>(`SELECT id FROM invoices WHERE ${where.join(' AND ')}`, params);
  const fulls: InvoiceFull[] = [];
  for (const r of rows) {
    const full = await getInvoiceFull(db, r.id as string, today);
    if (full) fulls.push(full);
  }
  return sortInvoicesAscending(fulls);
}

export function summarize(list: InvoiceFull[]): ExportSummary {
  const live = list.filter((f) => f.invoice.status !== 'cancelled');
  const s: ExportSummary = { count: live.length, taxablePaise: 0, gstPaise: 0, totalPaise: 0, paidPaise: 0, outstandingPaise: 0 };
  for (const f of live) {
    const i = f.invoice;
    s.taxablePaise += Number(i.taxable_paise);
    s.gstPaise += Number(i.cgst_paise) + Number(i.sgst_paise) + Number(i.igst_paise);
    s.totalPaise += Number(i.grand_total_paise);
    s.paidPaise += f.paidPaise;
    s.outstandingPaise += f.outstandingPaise;
  }
  return s;
}

export async function loadCustomers(db: Db, ids: string[]): Promise<Plain[]> {
  if (ids.length === 0) return [];
  const rows = await db.all<Row>(`SELECT * FROM customers WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
  return rows.map((r) => decodeRow('customers', r));
}
