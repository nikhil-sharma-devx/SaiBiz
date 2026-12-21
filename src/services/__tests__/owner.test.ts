import { randomUUID } from 'crypto';
import { runMigrations } from '@/db/migrate';
import { saveRow, type StoreEnv } from '@/db/rowStore';
import { createNodeDb } from '@/test-utils/nodeDb';
import { moneyToPay, ownerOverview } from '@/repos/ownerQueries';
import { payBucket, sortPayItems, summarisePay, type PayItem } from '@/domain/ownerMoney';
import { issueInvoice, recordPayment } from '../invoiceService';
import { addLabourPayment, saveGroup, saveProduction } from '../labourService';
import { recordTripPayment, saveTrip, saveVehicle } from '../transportService';
import { recordBillPayment, saveBill } from '../utilityService';
import { saveMaintenance } from '../maintenanceService';
import { saveBatch } from '../costingService';

const item = (o: Partial<PayItem>): PayItem => ({ key: 'k', kind: 'bill', title: 't', subtitle: '', dueDate: null, amountPaise: 100, href: '/x', ...o });

describe('what you owe: buckets and ordering', () => {
  it('overdue, due within a week, later, and no deadline', () => {
    expect(payBucket('2026-12-21', '2026-12-22')).toBe('overdue');
    expect(payBucket('2026-12-22', '2026-12-22')).toBe('soon');
    expect(payBucket('2026-12-29', '2026-12-22')).toBe('soon');
    expect(payBucket('2026-12-30', '2026-12-22')).toBe('later');
    expect(payBucket(null, '2026-12-22')).toBe('open');
  });
  it('sorts overdue first (oldest first), then soonest, then undated; biggest first within a tie', () => {
    const sorted = sortPayItems([
      item({ key: 'open', dueDate: null, amountPaise: 900 }), item({ key: 'later', dueDate: '2027-01-15' }), item({ key: 'soon', dueDate: '2026-12-24' }),
      item({ key: 'old', dueDate: '2026-12-01' }), item({ key: 'recent', dueDate: '2026-12-20' }), item({ key: 'openBig', dueDate: null, amountPaise: 9000 }),
    ], '2026-12-22').map((i) => i.key);
    expect(sorted).toEqual(['old', 'recent', 'soon', 'later', 'openBig', 'open']);
  });
  it('totals overdue and due-soon amounts and groups by kind', () => {
    const s = summarisePay([item({ kind: 'bill', dueDate: '2026-12-01', amountPaise: 500 }), item({ kind: 'transport', dueDate: '2026-12-23', amountPaise: 200 }), item({ kind: 'crew', amountPaise: 300 })], '2026-12-22');
    expect(s).toMatchObject({ totalPaise: 1000, overduePaise: 500, soonPaise: 200, overdueCount: 1, soonCount: 1, count: 3 });
    expect(s.byKind.map((k) => k.kind).sort()).toEqual(['bill', 'crew', 'transport']);
  });
});

describe('owner overview and the money-to-pay list', () => {
  it('pulls sales, costs, profit, cash movement and everything owed from across the plant', async () => {
    const db = createNodeDb();
    await runMigrations(db);
    const env: StoreEnv = { db, clock: { now: () => new Date().toISOString() }, uuid: randomUUID, userId: 'u1' };
    const company = await saveRow(env, 'companies', { name: 'Shree Sai', state_code: '08', invoice_prefix: 'SSFA', invoice_number_format: '{PREFIX}/{FYS}/{SEQ}', invoice_seq_padding: 4 });
    const bricks = (await saveRow(env, 'products', { name: 'Bricks', uom: 'Pcs', track_inventory: false })).id as string;
    const lime = (await saveRow(env, 'products', { name: 'Lime', uom: 'Bag', track_inventory: false })).id as string;

    // sales: 10,000 bricks at ₹2.50 = ₹25,000 + 5% GST; ₹10,000 received
    const inv = await issueInvoice(env, { companyId: company.id as string, buyerName: 'ABC Traders', buyerIdType: 'none', invoiceDate: '2026-12-10', dueDate: '2026-12-15', paymentType: 'credit', syncInventory: false,
      items: [{ productId: bricks, name: 'Bricks', uom: 'Pcs', quantityMilli: 10_000_000, ratePaise: 250, taxCategory: 'taxable', gstRateBp: 500 }] });
    await recordPayment(env, { invoiceId: inv, amountPaise: 1_000_000, date: '2026-12-11', method: 'UPI' });

    // costs: materials ₹1,050, crew ₹8,000 (₹5,000 paid), electricity ₹1,000/day share, maintenance ₹400 unpaid, transport ₹2,500 (₹1,000 paid)
    await saveBatch(env, { date: '2026-12-10', productId: bricks, bricks: '10000', materials: [{ productId: lime, quantity: '3', unitCost: '350' }] });
    const g = await saveGroup(env, { name: 'Crew A', defaultRate: '0.80', unit: 'Brick' });
    await saveProduction(env, { groupId: g.id as string, date: '2026-12-10', quantity: '10000', labourers: '10' });
    await addLabourPayment(env, { groupId: g.id as string, date: '2026-12-12', amount: '5000' });
    const bill = await saveBill(env, { type: 'electricity', billDate: '2027-01-02', periodFrom: '2026-12-01', periodTo: '2026-12-31', amount: '31000', dueDate: '2026-12-20' });
    await recordBillPayment(env, { billId: bill.id as string, date: '2026-12-21', amount: '1000' });
    await saveMaintenance(env, { date: '2026-12-10', category: 'machinery', asset: 'Press', item: 'Bearing', parts: '300', service: '100', engineerName: 'Ramesh' });
    const v = await saveVehicle(env, { vehicleType: 'truck', registrationNo: 'RJ14 GA 1', ownerType: 'hired', transporterName: 'Sharma Transport' });
    const trip = await saveTrip(env, { date: '2026-12-10', direction: 'outward', vehicleId: v.id as string, freight: '2500', dueDate: '2026-12-18', syncInventory: false });
    await recordTripPayment(env, { tripId: trip.id as string, date: '2026-12-12', amount: '1000' });

    const o = await ownerOverview(db, '2026-12-22', '2026-12-01', '2026-12-31');
    expect(o).toMatchObject({ salesPaise: 2_500_000, invoices: 1 });
    expect(o.costs).toEqual({ materials: 105_000, labour: 800_000, electricity: 3_100_000, maintenance: 40_000, transport: 250_000, other: 0 });
    expect(o.totalCostPaise).toBe(4_295_000);
    expect(o.profitPaise).toBe(2_500_000 - 4_295_000);
    expect(o.profitPercent).toBe(-71.8);
    // cash: ₹10,000 in; out = crew 5,000 + electricity 1,000 + transport 1,000
    expect(o).toMatchObject({ receivedPaise: 1_000_000, paidOutPaise: 700_000, netCashPaise: 300_000 });
    // customers owe grand total (₹26,250) minus ₹10,000, overdue since 15 Dec
    expect(o.toCollect).toMatchObject({ totalPaise: 1_625_000, overduePaise: 1_625_000, customers: 1 });

    const owed = await moneyToPay(db, '2026-12-22');
    expect(owed.map((i) => `${i.kind}:${i.amountPaise}`)).toEqual(['transport:150000', 'bill:3000000', 'crew:300000', 'maintenance:40000']); // overdue (oldest first), then no-deadline items
    expect(o.toPay).toMatchObject({ totalPaise: 150_000 + 3_000_000 + 300_000 + 40_000, overduePaise: 150_000 + 3_000_000, overdueCount: 2, count: 4 });
    expect(owed[0]).toMatchObject({ href: `/transport/trip/${trip.id as string}`, dueDate: '2026-12-18' });
  });
});

describe('archived records and inactive crews still count as money owed', () => {
  it('keeps an archived unpaid invoice in what customers owe', async () => {
    const db = createNodeDb();
    await runMigrations(db);
    const env: StoreEnv = { db, clock: { now: () => new Date().toISOString() }, uuid: randomUUID, userId: 'u1' };
    const co = await saveRow(env, 'companies', { name: 'Shree Sai', gstin: '08BQXPS5785C1ZY', state: 'Rajasthan', state_code: '08', invoice_prefix: 'SSFA', invoice_number_format: '{PREFIX}/{FYS}/{SEQ}', invoice_seq_padding: 4 });
    const id = await issueInvoice(env, {
      companyId: co.id as string, buyerName: 'ABC', buyerIdType: 'none', invoiceDate: '2026-06-10', paymentType: 'credit',
      items: [{ name: 'Bricks', hsn: '6815', uom: 'Pcs', quantityMilli: 1_000_000, ratePaise: 5000, taxCategory: 'taxable', gstRateBp: 500 }],
    });
    await saveRow(env, 'invoices', { id, archived: true });
    const o = await ownerOverview(db, '2026-06-20', '2026-06-01', '2026-06-30');
    expect(o.toCollect.totalPaise).toBeGreaterThan(0);
    expect(o.salesPaise).toBeGreaterThan(0);
  });
});
