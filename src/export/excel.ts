import * as XLSX from 'xlsx';
import { milliToDecimal } from '@/domain/money';
import type { InvoiceFull } from '@/services/invoiceService';
import type { Plain } from '@/db/rowStore';

/**
 * Builds the five-sheet workbook from real invoice data. Money cells are numbers in rupees
 * (paise/100, exact to 2 dp) with a currency format; dates are real Excel dates.
 */

const rupees = (p: unknown): number => Math.round(Number(p ?? 0)) / 100;
const date = (s: unknown): Date | string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s ?? ''));
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : '';
};
const MONEY = '#,##0.00';
const DATE = 'dd/mm/yyyy';

type Cell = string | number | Date | null;

function sheet(headers: string[], rows: Cell[][], fmt: Record<number, string>, widths?: number[]): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows], { cellDates: true });
  const range = XLSX.utils.decode_range(ws['!ref'] ?? 'A1');
  for (let r = 1; r <= range.e.r; r++) {
    for (const [c, z] of Object.entries(fmt)) {
      const cell = ws[XLSX.utils.encode_cell({ r, c: Number(c) })];
      if (cell && (cell.t === 'n' || cell.t === 'd')) cell.z = z;
    }
  }
  ws['!cols'] = (widths ?? headers.map((h) => Math.max(12, h.length + 2))).map((wch) => ({ wch }));
  ws['!freeze'] = { xSplit: 0, ySplit: 1 } as never;
  return ws;
}

export interface WorkbookInput {
  invoices: InvoiceFull[]; // ascending by number
  customers: Plain[];
}

export function buildWorkbook({ invoices, customers }: WorkbookInput): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  // 1. Invoice Summary
  const summaryRows: Cell[][] = invoices.map((f) => {
    const i = f.invoice;
    const cancelled = i.status === 'cancelled';
    return [
      String(i.invoice_number), date(i.invoice_date), String(i.buyer_name), String(i.buyer_id_number ?? ''),
      rupees(i.taxable_paise), rupees(i.cgst_paise), rupees(i.sgst_paise), rupees(i.igst_paise),
      rupees(i.other_charges_paise), rupees(i.round_off_paise), rupees(i.grand_total_paise),
      cancelled ? 'Cancelled' : f.paymentStatus.replace(/^./, (c) => c.toUpperCase()),
      rupees(f.paidPaise), cancelled ? 0 : rupees(f.outstandingPaise),
    ];
  });
  XLSX.utils.book_append_sheet(wb, sheet(
    ['Invoice Number', 'Invoice Date', 'Customer Name', 'Customer GSTIN/Aadhaar', 'Taxable Amount', 'CGST', 'SGST', 'IGST',
      'Other Charges', 'Round Off', 'Grand Total', 'Payment Status', 'Amount Paid', 'Outstanding'],
    summaryRows, { 1: DATE, 4: MONEY, 5: MONEY, 6: MONEY, 7: MONEY, 8: MONEY, 9: MONEY, 10: MONEY, 12: MONEY, 13: MONEY },
    [18, 12, 28, 22, 14, 12, 12, 12, 13, 10, 14, 14, 13, 13],
  ), 'Invoice Summary');

  // 2. Invoice Items
  const itemRows: Cell[][] = [];
  for (const f of invoices) for (const it of f.items) {
    itemRows.push([
      String(f.invoice.invoice_number), String(it.name), String(it.hsn ?? ''), String(it.uom), Number(milliToDecimal(Number(it.quantity_milli))),
      rupees(it.rate_paise), rupees(it.taxable_paise), (Number(it.cgst_bp) + Number(it.sgst_bp) + Number(it.igst_bp)) / 100,
      rupees(it.cgst_paise), rupees(it.sgst_paise), rupees(it.igst_paise), rupees(it.line_total_paise),
    ]);
  }
  XLSX.utils.book_append_sheet(wb, sheet(
    ['Invoice Number', 'Product Name', 'HSN', 'UOM', 'Quantity', 'Rate', 'Taxable Amount', 'GST %', 'CGST', 'SGST', 'IGST', 'Line Total'],
    itemRows, { 4: '#,##0.###', 5: MONEY, 6: MONEY, 7: '0.##"%"', 8: MONEY, 9: MONEY, 10: MONEY, 11: MONEY },
    [18, 28, 10, 8, 12, 12, 14, 9, 12, 12, 12, 14],
  ), 'Invoice Items');

  // 3. Customer Details
  const custRows: Cell[][] = customers.map((c) => [
    String(c.name), String(c.id_number ?? ''), String(c.address ?? ''), String(c.state ?? ''), String(c.state_code ?? ''),
    String(c.phone ?? ''), String(c.email ?? ''),
  ]);
  XLSX.utils.book_append_sheet(wb, sheet(
    ['Customer Name', 'GSTIN/Aadhaar', 'Address', 'State', 'State Code', 'Phone', 'Email'], custRows, {}, [28, 22, 40, 16, 10, 16, 26],
  ), 'Customer Details');

  // 4. GST Summary (rate-wise)
  const byRate = new Map<number, { taxable: number; cgst: number; sgst: number; igst: number }>();
  for (const f of invoices) {
    if (f.invoice.status === 'cancelled') continue;
    for (const s of f.taxSummary) {
      const k = Number(s.gst_rate_bp);
      const e = byRate.get(k) ?? { taxable: 0, cgst: 0, sgst: 0, igst: 0 };
      e.taxable += Number(s.taxable_paise); e.cgst += Number(s.cgst_paise); e.sgst += Number(s.sgst_paise); e.igst += Number(s.igst_paise);
      byRate.set(k, e);
    }
  }
  const rates = [...byRate.entries()].sort((a, b) => a[0] - b[0]);
  const gstRows: Cell[][] = rates.map(([bp, e]) => [bp / 100, rupees(e.taxable), rupees(e.cgst), rupees(e.sgst), rupees(e.igst), rupees(e.cgst + e.sgst + e.igst)]);
  const tot = rates.reduce((a, [, e]) => ({ taxable: a.taxable + e.taxable, cgst: a.cgst + e.cgst, sgst: a.sgst + e.sgst, igst: a.igst + e.igst }), { taxable: 0, cgst: 0, sgst: 0, igst: 0 });
  gstRows.push(['Total', rupees(tot.taxable), rupees(tot.cgst), rupees(tot.sgst), rupees(tot.igst), rupees(tot.cgst + tot.sgst + tot.igst)]);
  XLSX.utils.book_append_sheet(wb, sheet(
    ['GST Rate %', 'Taxable Amount', 'CGST', 'SGST', 'IGST', 'Total Tax'], gstRows, { 1: MONEY, 2: MONEY, 3: MONEY, 4: MONEY, 5: MONEY }, [12, 16, 14, 14, 14, 14],
  ), 'GST Summary');

  // 5. Payment Details
  const payRows: Cell[][] = [];
  for (const f of invoices) for (const p of f.payments) {
    payRows.push([String(f.invoice.invoice_number), String(f.invoice.buyer_name), date(p.payment_date), rupees(p.amount_paise), String(p.method), String(p.reference ?? ''), String(p.notes ?? '')]);
  }
  XLSX.utils.book_append_sheet(wb, sheet(
    ['Invoice Number', 'Customer', 'Payment Date', 'Amount', 'Method', 'Reference', 'Notes'], payRows, { 2: DATE, 3: MONEY }, [18, 28, 14, 14, 14, 20, 30],
  ), 'Payment Details');

  return wb;
}

export interface TableSheet {
  name: string;
  headers: string[];
  rows: Cell[][];
  /** column index -> 'money' | 'date' | 'qty' */
  formats?: Record<number, 'money' | 'date' | 'qty'>;
}

/** Generic workbook for reports, ledgers and expenses (money cells are rupees, from paise). */
export function buildTableWorkbook(sheets: TableSheet[]): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const fmt: Record<number, string> = {};
    for (const [c, k] of Object.entries(s.formats ?? {})) fmt[Number(c)] = k === 'money' ? MONEY : k === 'date' ? DATE : '#,##0.###';
    XLSX.utils.book_append_sheet(wb, sheet(s.headers, s.rows, fmt), s.name.slice(0, 31));
  }
  return wb;
}
export { rupees as paiseToRupees, date as isoToDate };

/** Base64 .xlsx for expo-file-system. */
export const workbookToBase64 = (wb: XLSX.WorkBook): string => XLSX.write(wb, { type: 'base64', bookType: 'xlsx', cellDates: true });
