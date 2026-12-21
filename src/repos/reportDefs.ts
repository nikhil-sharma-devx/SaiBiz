import type { Db } from '@/db/types';
import { bpToPercent, formatIndianNumber, milliToDecimal } from '@/domain/money';
import {
  customerSalesReport, expenseByCategory, gstRateReport, hsnReport, listInvoices, paymentMethodReport, productSalesReport,
  receivables, salesReport, type ReportRange, type SalesGroup,
} from './queries';
import type { ReportTable } from '@/export/reportHtml';
import type { TableSheet } from '@/export/excel';

export type Kind = 'text' | 'money' | 'qty' | 'pct' | 'int';
export interface ReportData {
  title: string;
  subtitle: string;
  columns: { label: string; kind: Kind }[];
  rows: (string | number)[][]; // money in paise, qty in milli, pct in bp
  totals?: (string | number)[];
}

export type ReportKey =
  | 'sales_day' | 'sales_week' | 'sales_month' | 'sales_quarter' | 'sales_year'
  | 'gst_rate' | 'hsn' | 'customers' | 'products' | 'payments' | 'outstanding' | 'status' | 'expenses';

export const REPORTS: { key: ReportKey; label: string }[] = [
  { key: 'sales_day', label: 'Daily sales' }, { key: 'sales_week', label: 'Weekly sales' }, { key: 'sales_month', label: 'Monthly sales' },
  { key: 'sales_quarter', label: 'Quarterly sales' }, { key: 'sales_year', label: 'Financial-year sales' }, { key: 'gst_rate', label: 'GST by rate' },
  { key: 'hsn', label: 'HSN summary' }, { key: 'customers', label: 'Customer-wise sales' }, { key: 'products', label: 'Product-wise sales' },
  { key: 'payments', label: 'Payments by method' }, { key: 'outstanding', label: 'Outstanding by customer' }, { key: 'status', label: 'Paid vs unpaid' },
  { key: 'expenses', label: 'Expenses (separate from sales)' },
];

const sumCols = (rows: (string | number)[][], idx: number[]) => idx.map((i) => rows.reduce((a, r) => a + Number(r[i]), 0));

export async function buildReport(db: Db, key: ReportKey, r: ReportRange, today: string): Promise<ReportData> {
  const sub = `${r.from} to ${r.to}`;
  if (key.startsWith('sales_')) {
    const group = key.slice(6) as SalesGroup;
    const rows = (await salesReport(db, r, group)).map((x) => [x.period, x.count, x.taxable, x.gst, x.total]);
    const [c, t, g, tot] = sumCols(rows, [1, 2, 3, 4]);
    return { title: REPORTS.find((x) => x.key === key)!.label, subtitle: sub, columns: [{ label: 'Period', kind: 'text' }, { label: 'Invoices', kind: 'int' }, { label: 'Taxable', kind: 'money' }, { label: 'GST', kind: 'money' }, { label: 'Total', kind: 'money' }], rows, totals: ['Total', c!, t!, g!, tot!] };
  }
  switch (key) {
    case 'gst_rate': {
      const rows = (await gstRateReport(db, r)).map((x) => [x.rate, x.taxable, x.cgst, x.sgst, x.igst, x.cgst + x.sgst + x.igst]);
      const [t, c, s, i, tt] = sumCols(rows, [1, 2, 3, 4, 5]);
      return { title: 'GST summary by rate', subtitle: sub, columns: [{ label: 'GST rate', kind: 'pct' }, { label: 'Taxable', kind: 'money' }, { label: 'CGST', kind: 'money' }, { label: 'SGST', kind: 'money' }, { label: 'IGST', kind: 'money' }, { label: 'Total tax', kind: 'money' }], rows, totals: ['Total', t!, c!, s!, i!, tt!] };
    }
    case 'hsn': {
      const rows = (await hsnReport(db, r)).map((x) => [x.hsn, x.qtyMilli, x.taxable, x.tax]);
      const [, t, tx] = sumCols(rows, [1, 2, 3]);
      return { title: 'HSN-wise sales summary', subtitle: sub, columns: [{ label: 'HSN', kind: 'text' }, { label: 'Quantity', kind: 'qty' }, { label: 'Taxable', kind: 'money' }, { label: 'Tax', kind: 'money' }], rows, totals: ['Total', '', t!, tx!] };
    }
    case 'customers': {
      const rows = (await customerSalesReport(db, r)).map((x) => [x.name, x.count, x.taxable, x.total]);
      const [c, t, tot] = sumCols(rows, [1, 2, 3]);
      return { title: 'Customer-wise sales', subtitle: sub, columns: [{ label: 'Customer', kind: 'text' }, { label: 'Invoices', kind: 'int' }, { label: 'Taxable', kind: 'money' }, { label: 'Total billed', kind: 'money' }], rows, totals: ['Total', c!, t!, tot!] };
    }
    case 'products': {
      const rows = (await productSalesReport(db, r)).map((x) => [`${x.name} (${x.uom})`, x.qtyMilli, x.revenue, x.avgRatePaise]);
      return { title: 'Product-wise sales', subtitle: sub, columns: [{ label: 'Product', kind: 'text' }, { label: 'Qty sold', kind: 'qty' }, { label: 'Revenue (taxable)', kind: 'money' }, { label: 'Avg rate', kind: 'money' }], rows, totals: ['Total', '', sumCols(rows, [2])[0]!, ''] };
    }
    case 'payments': {
      const rows = (await paymentMethodReport(db, r)).map((x) => [x.method, x.count, x.total]);
      const [c, t] = sumCols(rows, [1, 2]);
      return { title: 'Payments received by method', subtitle: sub, columns: [{ label: 'Method', kind: 'text' }, { label: 'Payments', kind: 'int' }, { label: 'Amount', kind: 'money' }], rows, totals: ['Total', c!, t!] };
    }
    case 'outstanding': {
      const rec = await receivables(db, today);
      const rows = rec.customers.map((c) => [c.name, c.outstanding, c.overdue]);
      const [o, v] = sumCols(rows, [1, 2]);
      return { title: 'Outstanding balances', subtitle: `as of ${today}`, columns: [{ label: 'Customer', kind: 'text' }, { label: 'Outstanding', kind: 'money' }, { label: 'Overdue', kind: 'money' }], rows, totals: ['Total', o!, v!] };
    }
    case 'status': {
      const inv = (await listInvoices(db, { today, archived: 'all' })).filter((x) => x.status === 'issued' && x.invoice_date >= r.from && x.invoice_date <= r.to);
      const g = (s: string) => inv.filter((x) => x.payment_status === s);
      const rows = ['paid', 'partial', 'unpaid', 'overdue'].map((s) => [s[0]!.toUpperCase() + s.slice(1), g(s).length, g(s).reduce((a, x) => a + x.grand_total_paise, 0), g(s).reduce((a, x) => a + x.outstanding_paise, 0)]);
      const [c, t, o] = sumCols(rows, [1, 2, 3]);
      return { title: 'Paid vs unpaid invoices', subtitle: sub, columns: [{ label: 'Status', kind: 'text' }, { label: 'Invoices', kind: 'int' }, { label: 'Invoice value', kind: 'money' }, { label: 'Outstanding', kind: 'money' }], rows, totals: ['Total', c!, t!, o!] };
    }
    case 'expenses': {
      const rows = (await expenseByCategory(db, r)).map((x) => [x.category, x.count, x.total]);
      const [c, t] = sumCols(rows, [1, 2]);
      return { title: 'Expenses by category', subtitle: `${sub} · recorded expenses only; this is not audited profit`, columns: [{ label: 'Category', kind: 'text' }, { label: 'Entries', kind: 'int' }, { label: 'Amount', kind: 'money' }], rows, totals: ['Total', c!, t!] };
    }
  }
  throw new Error(`Unknown report ${key}`);
}

const fmt = (kind: Kind, v: string | number): string => {
  if (typeof v === 'string') return v;
  if (kind === 'money') return formatIndianNumber(v);
  if (kind === 'qty') return milliToDecimal(v) || '0';
  if (kind === 'pct') return `${bpToPercent(v)}%`;
  return String(v);
};

export const toReportTable = (d: ReportData): ReportTable => ({
  title: d.title, subtitle: d.subtitle,
  columns: d.columns.map((c) => ({ label: c.label, align: c.kind === 'text' ? 'left' : 'right' })),
  rows: d.rows.map((r) => r.map((v, i) => fmt(d.columns[i]!.kind, v))),
  totalsRow: d.totals?.map((v, i) => fmt(d.columns[i]!.kind, v)),
});

export function toSheet(d: ReportData): TableSheet {
  const cell = (kind: Kind, v: string | number): string | number => (typeof v === 'string' ? v : kind === 'money' ? v / 100 : kind === 'qty' ? v / 1000 : kind === 'pct' ? v / 100 : v);
  const rows = d.rows.map((r) => r.map((v, i) => cell(d.columns[i]!.kind, v)));
  if (d.totals) rows.push(d.totals.map((v, i) => cell(d.columns[i]!.kind, v)));
  const formats: TableSheet['formats'] = {};
  d.columns.forEach((c, i) => { if (c.kind === 'money') formats[i] = 'money'; if (c.kind === 'qty') formats[i] = 'qty'; });
  return { name: d.title.slice(0, 31), headers: d.columns.map((c) => c.label), rows, formats };
}
