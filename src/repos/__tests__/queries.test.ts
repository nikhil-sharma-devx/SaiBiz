import { randomUUID } from 'crypto';
import { runMigrations } from '@/db/migrate';
import { saveRow, type StoreEnv } from '@/db/rowStore';
import { createNodeDb } from '@/test-utils/nodeDb';
import { cancelInvoice, issueInvoice, recordPayment, saveDraft, type InvoiceInput } from '@/services/invoiceService';
import {
  customerLedger, dashboardStats, gstRateReport, listCustomers, listInvoices, paymentMethodReport, productSalesReport,
  receivables, salesReport, stockLevels, globalSearch,
} from '../queries';

async function seed() {
  const db = createNodeDb();
  await runMigrations(db);
  const env: StoreEnv = { db, clock: { now: () => new Date().toISOString() }, uuid: randomUUID, userId: 'u1' };
  const company = await saveRow(env, 'companies', { name: 'SSFA', state_code: '08', invoice_prefix: 'SSFA', inventory_enabled: true });
  const abc = await saveRow(env, 'customers', { name: 'ABC Traders', id_type: 'none', phone: '98290' });
  const xyz = await saveRow(env, 'customers', { name: 'XYZ Builders', id_type: 'none' });
  const bricks = await saveRow(env, 'products', { name: 'Fly Ash Bricks', uom: 'Pcs', gst_rate_bp: 500, default_rate_paise: 500, track_inventory: true });
  await saveRow(env, 'stock_movements', { product_id: bricks.id, movement_type: 'production', quantity_milli: 5_000_000, movement_date: '2026-11-01' });
  const mk = (cust: Record<string, unknown>, name: string, date: string, qty: number, rate: number, gst: number, over: Partial<InvoiceInput> = {}): InvoiceInput => ({
    companyId: company.id as string, customerId: cust.id as string, buyerName: name, buyerIdType: 'none', invoiceDate: date, paymentType: 'credit', dueDate: '2026-12-31',
    items: [{ productId: bricks.id as string, name: 'Fly Ash Bricks', hsn: '6815', uom: 'Pcs', quantityMilli: qty * 1000, ratePaise: rate, taxCategory: 'taxable', gstRateBp: gst }], ...over,
  });
  const i1 = await issueInvoice(env, mk(abc, 'ABC Traders', '2026-11-05', 1000, 500, 500)); // 5000 + 250 = 5250
  const i2 = await issueInvoice(env, mk(abc, 'ABC Traders', '2026-12-05', 500, 1000, 1800)); // 5000 + 900 = 5900
  const i3 = await issueInvoice(env, mk(xyz, 'XYZ Builders', '2026-12-20', 200, 1000, 1800)); // 2000+360 = 2360
  await recordPayment(env, { invoiceId: i1, amountPaise: 525000, date: '2026-11-10', method: 'Cash' });
  await recordPayment(env, { invoiceId: i2, amountPaise: 100000, date: '2026-12-06', method: 'UPI', reference: 'UTR-77' });
  return { db, env, ids: { i1, i2, i3 }, abc, xyz, mk, company };
}

describe('invoice list', () => {
  it('computes payment status, sorts and filters', async () => {
    const { db } = await seed();
    const all = await listInvoices(db, { today: '2026-12-20', sort: 'number', desc: false });
    expect(all.map((x) => x.payment_status)).toEqual(['paid', 'partial', 'unpaid']);
    expect(all[1]).toMatchObject({ paid_paise: 100000, outstanding_paise: 490000 });
    expect((await listInvoices(db, { status: 'paid' })).length).toBe(1);
    expect((await listInvoices(db, { sort: 'total', desc: true }))[0]!.grand_total_paise).toBe(590000);
    expect((await listInvoices(db, { search: 'UTR-77' })).map((x) => x.buyer_name)).toEqual(['ABC Traders']);
    expect((await listInvoices(db, { search: 'xyz' })).length).toBe(1);
    const overdue = await listInvoices(db, { today: '2027-01-15', status: 'overdue' });
    expect(overdue.length).toBe(2); // i2 and i3 are past 2026-12-31
  });

  it('hides drafts from stats but lists them', async () => {
    const { db, env, mk, abc } = await seed();
    await saveDraft(env, mk(abc, 'ABC Traders', '2026-12-21', 1, 100, 500));
    expect((await listInvoices(db, { status: 'draft' })).length).toBe(1);
    expect((await dashboardStats(db, '2026-12-21')).totalInvoices).toBe(3);
  });
});

describe('dashboard & receivables', () => {
  it('derives every figure from real records', async () => {
    const { db } = await seed();
    const s = await dashboardStats(db, '2026-12-20');
    expect(s.totalInvoices).toBe(3);
    expect(s.todayInvoices).toBe(1);
    expect(s.monthInvoices).toBe(2);
    expect(s.billedPaise).toBe(525000 + 590000 + 236000);
    expect(s.taxablePaise).toBe(500000 + 500000 + 200000);
    expect(s.gstPaise).toBe(25000 + 90000 + 36000);
    expect(s.pendingPaise).toBe(0 + 490000 + 236000);
    expect([s.paidCount, s.partialCount, s.unpaidCount]).toEqual([1, 1, 1]);
    expect(s.monthly.find((m) => m.month === '2026-12')!.totalPaise).toBe(590000 + 236000);
    expect(s.pendingSync).toBeGreaterThan(0);
    const r = await receivables(db, '2026-12-20');
    expect(r.outstanding).toBe(726000);
    expect(r.customers[0]).toMatchObject({ name: 'ABC Traders', outstanding: 490000 });
  });
});

describe('customer ledger', () => {
  it('builds a chronological statement with running balance', async () => {
    const { db, abc } = await seed();
    const l = await customerLedger(db, abc.id as string);
    expect(l.entries.map((e) => [e.kind, e.debit, e.credit, e.balance])).toEqual([
      ['invoice', 525000, 0, 525000], ['payment', 0, 525000, 0], ['invoice', 590000, 0, 590000], ['payment', 0, 100000, 490000],
    ]);
    expect(l.closing).toBe(490000);
    const dec = await customerLedger(db, abc.id as string, '2026-12-01', '2026-12-31');
    expect(dec.entries[0]).toMatchObject({ kind: 'opening', balance: 0 });
    expect(dec.entries.length).toBe(3);
    expect(dec.closing).toBe(490000);
    const customers = await listCustomers(db);
    expect(customers.find((c) => c.name === 'ABC Traders')).toMatchObject({ billed_paise: 1115000, outstanding_paise: 490000, invoice_count: 2 });
  });
});

describe('reports', () => {
  it('aggregates sales, GST, products and payments', async () => {
    const { db } = await seed();
    const range = { from: '2026-11-01', to: '2026-12-31' };
    const monthly = await salesReport(db, range, 'month');
    expect(monthly.map((m) => [m.period, m.total])).toEqual([['2026-11', 525000], ['2026-12', 826000]]);
    const gst = await gstRateReport(db, range);
    expect(gst.map((g) => [g.rate, g.taxable, g.cgst + g.sgst])).toEqual([[500, 500000, 25000], [1800, 700000, 126000]]);
    const prod = await productSalesReport(db, range);
    expect(prod[0]).toMatchObject({ name: 'Fly Ash Bricks', qtyMilli: 1_700_000, revenue: 1_200_000 });
    expect(prod[0]!.avgRatePaise).toBe(Math.round((1_200_000 * 1000) / 1_700_000));
    expect((await paymentMethodReport(db, range)).map((p) => [p.method, p.total])).toEqual([['Cash', 525000], ['UPI', 100000]]);
    expect((await salesReport(db, range, 'quarter')).map((q) => q.period)).toEqual(['2026-27 Q3']);
  });
});

describe('inventory & search', () => {
  it('tracks stock from production minus sales, and restores it on cancellation', async () => {
    const { db, env, ids } = await seed();
    let s = (await stockLevels(db))[0]!;
    expect(s).toMatchObject({ producedMilli: 5_000_000, soldMilli: 1_700_000, remainingMilli: 3_300_000 });
    await cancelInvoice(env, ids.i3, 'returned');
    s = (await stockLevels(db))[0]!;
    expect(s.remainingMilli).toBe(3_500_000);
  });

  it('searches across invoices, customers and payment references', async () => {
    const { db } = await seed();
    const r = await globalSearch(db, 'UTR');
    expect(r.payments).toHaveLength(1);
    expect(r.invoices).toHaveLength(1);
    expect((await globalSearch(db, '98290')).customers.map((c) => c.name)).toEqual(['ABC Traders']);
    expect((await globalSearch(db, 'a')).invoices).toEqual([]); // too short
  });
});
