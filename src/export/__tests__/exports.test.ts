import { randomUUID } from 'crypto';
import * as XLSX from 'xlsx';
import { runMigrations } from '@/db/migrate';
import { saveRow, type StoreEnv } from '@/db/rowStore';
import { createNodeDb } from '@/test-utils/nodeDb';
import { cancelInvoice, issueInvoice, recordPayment, type InvoiceInput } from '@/services/invoiceService';
import { resolveRange } from '../dateRanges';
import { loadCustomers, queryExportInvoices, summarize } from '../exportData';
import { buildWorkbook, workbookToBase64 } from '../excel';

describe('date ranges', () => {
  const today = '2026-12-20'; // a Sunday
  it('resolves presets', () => {
    expect(resolveRange('today', today)).toEqual({ from: today, to: today });
    expect(resolveRange('yesterday', today)).toEqual({ from: '2026-12-19', to: '2026-12-19' });
    expect(resolveRange('this_week', today)).toEqual({ from: '2026-12-14', to: '2026-12-20' });
    expect(resolveRange('last_week', today)).toEqual({ from: '2026-12-07', to: '2026-12-13' });
    expect(resolveRange('this_month', today)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(resolveRange('last_month', today)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(resolveRange('last_2_months', today)).toEqual({ from: '2026-10-01', to: '2026-11-30' });
    expect(resolveRange('last_3_months', today)).toEqual({ from: '2026-09-01', to: '2026-11-30' });
    expect(resolveRange('this_fy', today)).toEqual({ from: '2026-04-01', to: '2027-03-31' });
    expect(resolveRange('last_fy', today)).toEqual({ from: '2025-04-01', to: '2026-03-31' });
  });
  it('handles year boundaries and bad custom ranges', () => {
    expect(resolveRange('last_month', '2027-01-15')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(resolveRange('last_3_months', '2027-02-10')).toEqual({ from: '2026-11-01', to: '2027-01-31' });
    expect(resolveRange('last_fy', '2027-02-10')).toEqual({ from: '2025-04-01', to: '2026-03-31' });
    expect(() => resolveRange('custom', today, { from: '2026-02-01', to: '2026-01-01' })).toThrow();
  });
});

async function seed() {
  const db = createNodeDb();
  await runMigrations(db);
  const env: StoreEnv = { db, clock: { now: () => new Date().toISOString() }, uuid: randomUUID, userId: 'u1' };
  const company = await saveRow(env, 'companies', { name: 'SSFA', state_code: '08', invoice_prefix: 'SSFA' });
  const cust = await saveRow(env, 'customers', { name: 'ABC Traders', id_type: 'gstin', id_number: '08AAAAA0000A1Z5', state: 'Rajasthan', state_code: '08', phone: '99999' });
  const mk = (date: string, rate: number, gst: number, over: Partial<InvoiceInput> = {}): InvoiceInput => ({
    companyId: company.id as string, customerId: cust.id as string, buyerName: 'ABC Traders', buyerIdType: 'gstin', buyerIdNumber: '08AAAAA0000A1Z5',
    buyerStateCode: '08', invoiceDate: date, paymentType: 'credit',
    items: [{ name: 'Bricks', hsn: '6815', uom: 'Pcs', quantityMilli: 1_000_000, ratePaise: rate, taxCategory: 'taxable', gstRateBp: gst }], ...over,
  });
  const ids = [
    await issueInvoice(env, mk('2026-11-05', 500, 500)),   // 0001 ₹5000 +5%
    await issueInvoice(env, mk('2026-11-20', 600, 1800)),  // 0002
    await issueInvoice(env, mk('2026-12-02', 700, 1800)),  // 0003
    await issueInvoice(env, mk('2026-12-10', 800, 500)),   // 0004
  ];
  return { db, env, ids, mk, company, cust };
}

describe('export queries', () => {
  it('filters by date range, returns ascending numbers and excludes drafts/cancelled', async () => {
    const { db, env, ids } = await seed();
    await cancelInvoice(env, ids[1]!, 'test');
    const nov = await queryExportInvoices(db, { from: '2026-11-01', to: '2026-11-30' });
    expect(nov.map((f) => f.invoice.invoice_number)).toEqual(['SSFA/26-27/0001']);
    const all = await queryExportInvoices(db, { fiscalYear: '2026-27', includeCancelled: true });
    expect(all.map((f) => f.invoice.invoice_number)).toEqual(['SSFA/26-27/0001', 'SSFA/26-27/0002', 'SSFA/26-27/0003', 'SSFA/26-27/0004']);
    const range = await queryExportInvoices(db, { fiscalYear: '2026-27', seqFrom: 3, seqTo: 4 });
    expect(range.map((f) => f.invoice.invoice_seq)).toEqual([3, 4]);
    const selected = await queryExportInvoices(db, { invoiceIds: [ids[3]!, ids[0]!] });
    expect(selected.map((f) => f.invoice.invoice_seq)).toEqual([1, 4]);
  });

  it('summarises counts and totals from real records', async () => {
    const { db, env, ids } = await seed();
    await recordPayment(env, { invoiceId: ids[0]!, amountPaise: 100000, date: '2026-11-06', method: 'UPI' });
    const list = await queryExportInvoices(db, { fiscalYear: '2026-27' }, '2026-12-20');
    const s = summarize(list);
    expect(s.count).toBe(4);
    expect(s.taxablePaise).toBe(500000 + 600000 + 700000 + 800000);
    expect(s.paidPaise).toBe(100000);
    expect(s.totalPaise - s.paidPaise).toBe(s.outstandingPaise);
  });
});

describe('Excel workbook', () => {
  it('has the five sheets with real data, dates and rate-wise GST', async () => {
    const { db, env, ids } = await seed();
    await recordPayment(env, { invoiceId: ids[0]!, amountPaise: 100000, date: '2026-11-06', method: 'UPI', reference: 'UTR9' });
    const invoices = await queryExportInvoices(db, { fiscalYear: '2026-27' }, '2026-12-20');
    const customers = await loadCustomers(db, [...new Set(invoices.map((f) => f.invoice.customer_id as string))]);
    const b64 = workbookToBase64(buildWorkbook({ invoices, customers }));
    const wb = XLSX.read(b64, { type: 'base64', cellDates: true, cellNF: true });
    expect(wb.SheetNames).toEqual(['Invoice Summary', 'Invoice Items', 'Customer Details', 'GST Summary', 'Payment Details']);

    const sum = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['Invoice Summary']!);
    expect(sum).toHaveLength(4);
    expect(sum[0]!['Invoice Number']).toBe('SSFA/26-27/0001');
    expect(sum[0]!['Taxable Amount']).toBe(5000);
    expect(sum[0]!['CGST']).toBe(125);
    expect(sum[0]!['Grand Total']).toBe(5250);
    expect(sum[0]!['Amount Paid']).toBe(1000);
    expect(sum[0]!['Outstanding']).toBe(4250);
    expect(sum[0]!['Invoice Date']).toBeInstanceOf(Date);

    const items = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['Invoice Items']!);
    expect(items).toHaveLength(4);
    expect(items[1]).toMatchObject({ 'Product Name': 'Bricks', HSN: '6815', Quantity: 1000, 'GST %': 18 });

    const gst = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['GST Summary']!);
    expect(gst.map((g) => g['GST Rate %'])).toEqual([5, 18, 'Total']);
    expect(gst[0]!['Taxable Amount']).toBe(5000 + 8000);
    expect(gst[2]!['Taxable Amount']).toBe(26000);

    expect(XLSX.utils.sheet_to_json(wb.Sheets['Customer Details']!)).toHaveLength(1);
    const pay = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['Payment Details']!);
    expect(pay[0]).toMatchObject({ Amount: 1000, Method: 'UPI', Reference: 'UTR9' });
    expect(wb.Sheets['Invoice Summary']!['E2']!.z).toBe('#,##0.00');
  });
});
