import { randomUUID } from 'crypto';
import { runMigrations } from '@/db/migrate';
import { saveRow, type StoreEnv } from '@/db/rowStore';
import { createNodeDb } from '@/test-utils/nodeDb';
import { stockLevels } from '@/repos/queries';
import { billsSummary, brickCosting, listMaintenance, looseMaterials, maintenanceSummary, getBillDetail, labourBricksOnDay, listBatches, listBills } from '@/repos/costingQueries';
import { billShareInRange, computeCosting, perBrickText, perThousandPaise, type CostKey } from '@/domain/costing';
import { addStockMovement } from '../masterData';
import { saveGroup, saveProduction } from '../labourService';
import { issueInvoice } from '../invoiceService';
import { deleteMaintenance, restoreMaintenance, saveMaintenance } from '../maintenanceService';
import { deleteBatch, restoreBatch, saveBatch } from '../costingService';
import { deleteBill, recordBillPayment, restoreBill, restoreBillPayment, saveBill, voidBillPayment } from '../utilityService';

async function setup() {
  const db = createNodeDb();
  await runMigrations(db);
  const env: StoreEnv = { db, clock: { now: () => new Date().toISOString() }, uuid: randomUUID, userId: 'u1' };
  const mk = async (name: string, uom: string) => (await saveRow(env, 'products', { name, uom, track_inventory: true, gst_rate_bp: 500, tax_category: 'taxable' })).id as string;
  const bricks = await mk('Fly Ash Bricks', 'Pcs');
  const flyAsh = await mk('Fly Ash', 'Ton');
  const cement = await mk('Cement', 'Bag');
  await addStockMovement(env, { productId: flyAsh, type: 'opening', quantity: '100', date: '2026-12-01' });
  await addStockMovement(env, { productId: cement, type: 'opening', quantity: '500', date: '2026-12-01' });
  return { db, env, bricks, flyAsh, cement };
}
const level = async (db: StoreEnv['db'], id: string) => (await stockLevels(db)).find((x) => x.id === id)!.remainingMilli;

describe('costing maths', () => {
  it('cost per 1000 and per brick are exact', () => {
    expect(perThousandPaise(1_460_000, 10_000_000)).toBe(146_000); // ₹14,600 over 10,000 bricks = ₹1,460 per 1000
    expect(perBrickText(146_000)).toBe('1.460');
    expect(perThousandPaise(100, 0)).toBeNull();
    expect(perThousandPaise(1_000_000_000_000, 1_000)).toBe(1_000_000_000_000_000);
  });
  it('a bill covering a period is spread over its days; a bill without a period belongs to its date', () => {
    const b = { amountPaise: 3_100_000, billDate: '2027-01-05', periodFrom: '2026-12-01', periodTo: '2026-12-31' };
    expect(billShareInRange(b, '2026-12-01', '2026-12-31')).toBe(3_100_000);
    expect(billShareInRange(b, '2026-12-10', '2026-12-10')).toBe(100_000);
    expect(billShareInRange(b, '2026-12-25', '2027-01-10')).toBe(700_000); // 7 of 31 days
    expect(billShareInRange(b, '2027-01-01', '2027-01-31')).toBe(0);
    expect(billShareInRange({ amountPaise: 5000, billDate: '2026-12-10' }, '2026-12-01', '2026-12-31')).toBe(5000);
    expect(billShareInRange({ amountPaise: 5000, billDate: '2026-11-10' }, '2026-12-01', '2026-12-31')).toBe(0);
  });
  it('the owner chooses which costs make up the price of a brick; profit = selling price - that cost', () => {
    const costs: Record<CostKey, number> = { materials: 560_000, labour: 800_000, electricity: 100_000, maintenance: 40_000, loading: 150_000, freight: 50_000, other: 200_000 };
    const base = { costs, bricksMilli: 10_000_000, sellPerThousand: 250_000 };
    const a = computeCosting({ ...base, include: ['materials', 'labour', 'electricity'] });
    expect(a).toMatchObject({ totalPaise: 1_460_000, costPerThousand: 146_000, marginPerThousand: 104_000, marginPercent: 41.6 });
    const b = computeCosting({ ...base, include: ['materials', 'labour', 'electricity', 'maintenance', 'loading', 'freight', 'other'] });
    expect(b).toMatchObject({ totalPaise: 1_900_000, costPerThousand: 190_000, marginPerThousand: 60_000, marginPercent: 24 });
    expect(b.parts.every((x) => x.included)).toBe(true);
    expect(computeCosting({ ...base, include: [] })).toMatchObject({ totalPaise: 0, costPerThousand: 0 });
    expect(computeCosting({ ...base, include: ['materials'], bricksMilli: 0 }).costPerThousand).toBeNull(); // no bricks, no price
    expect(computeCosting({ ...base, include: ['materials'], bricksMilli: 5_000_000 }).costPerThousand).toBe(112_000); // a typed quantity changes the divisor
  });
});

describe('daily batches and materials', () => {
  it('records bricks and materials, copies the unit cost, takes tracked materials out of stock, follows edits, delete and undo', async () => {
    const { env, db, bricks, flyAsh, cement } = await setup();
    const b = await saveBatch(env, { date: '2026-12-10', productId: bricks, bricks: '10000', materials: [{ productId: flyAsh, quantity: '2', unitCost: '800' }, { productId: cement, quantity: '10', unitCost: '400' }] });
    const [row] = await listBatches(db, '2026-12-01', '2026-12-31');
    expect(row).toMatchObject({ bricksMilli: 10_000_000, materialsPaise: 560_000, productName: 'Fly Ash Bricks' });
    expect(await level(db, flyAsh)).toBe(98_000);
    expect(await level(db, cement)).toBe(490_000);
    // edit: less cement, drop fly ash
    const cementLine = row!.materials.find((m) => m.name === 'Cement')!;
    await saveBatch(env, { id: b.id as string, date: '2026-12-10', productId: bricks, bricks: '12000', materials: [{ id: cementLine.id, productId: cement, quantity: '6', unitCost: '400' }] });
    expect(await level(db, flyAsh)).toBe(100_000);
    expect(await level(db, cement)).toBe(494_000);
    expect((await listBatches(db, '2026-12-01', '2026-12-31'))[0]).toMatchObject({ bricksMilli: 12_000_000, materialsPaise: 240_000 });
    await deleteBatch(env, b.id as string);
    expect(await level(db, cement)).toBe(500_000);
    expect(await listBatches(db, '2026-12-01', '2026-12-31')).toHaveLength(0);
    await restoreBatch(env, b.id as string);
    expect(await level(db, cement)).toBe(494_000);
  });

  it('a blank cost uses the last purchase rate; checks quantities, duplicates and stock', async () => {
    const { env, db, bricks, flyAsh } = await setup();
    await expect(saveBatch(env, { date: '2026-12-10', bricks: '0', materials: [] })).rejects.toThrow('bricks');
    await expect(saveBatch(env, { date: '2026-12-10', bricks: '100', materials: [{ productId: flyAsh, quantity: '1' }, { productId: flyAsh, quantity: '2' }] })).rejects.toThrow('once per day');
    await expect(saveBatch(env, { date: '2026-12-10', bricks: '100', materials: [{ productId: flyAsh, quantity: '500', unitCost: '1' }] })).rejects.toThrow('Not enough stock');
    await saveBatch(env, { date: '2026-12-10', productId: bricks, bricks: '100', materials: [{ productId: flyAsh, quantity: '1' }] });
    expect((await listBatches(db, '2026-12-01', '2026-12-31'))[0]!.materials[0]!.unitCostPaise).toBe(0);
  });

  it('prefills from what the crews made that day', async () => {
    const { env, db } = await setup();
    const g = await saveGroup(env, { name: 'Crew', defaultRate: '0.80', unit: 'Brick' });
    await saveProduction(env, { groupId: g.id as string, date: '2026-12-10', quantity: '10000', labourers: '10' });
    await saveProduction(env, { groupId: g.id as string, date: '2026-12-10', quantity: '10000', labourers: '6', activity: 'removal' });
    expect(await labourBricksOnDay(db, '2026-12-10')).toBe(10_000_000);
  });
});

describe('loose materials (lime, fly ash by the load...) without stock tracking', () => {
  it('are costed by name and unit, never touch stock, and add up across days', async () => {
    const { env, db, bricks, cement } = await setup();
    await saveBatch(env, { date: '2026-12-10', productId: bricks, bricks: '10000', materials: [
      { name: 'Lime', unit: 'Bag', quantity: '3', unitCost: '350' },
      { name: 'Fly ash (loose)', unit: 'Load', quantity: '1', unitCost: '6000' },
      { productId: cement, quantity: '10', unitCost: '400' },
    ] });
    const level0 = await level(db, cement);
    expect(level0).toBe(490_000); // only the tracked product moved
    await saveBatch(env, { date: '2026-12-11', productId: bricks, bricks: '10000', materials: [{ name: 'lime', unit: 'Bag', quantity: '2' }] }); // blank cost = last cost used for Lime
    const c = await brickCosting(db, '2026-12-10', '2026-12-11');
    expect(c.costs.materials).toBe(105_000 + 600_000 + 400_000 + 70_000);
    expect(c.materials.find((m) => m.name.toLowerCase() === 'lime')).toMatchObject({ quantityMilli: 5_000, costPaise: 175_000, productId: null });
    expect(perThousandPaise(c.costs.materials, c.bricksMilli)).toBe(Math.round((1_175_000 * 1_000_000) / 20_000_000));
    expect(await looseMaterials(db)).toEqual(expect.arrayContaining([expect.objectContaining({ name: expect.stringMatching(/lime/i), unit: 'Bag', costPaise: 35_000 })]));
  });
  it('needs a name, and the same name twice in a day is refused', async () => {
    const { env } = await setup();
    await expect(saveBatch(env, { date: '2026-12-10', bricks: '100', materials: [{ quantity: '1', unitCost: '1' }] })).rejects.toThrow('name');
    await expect(saveBatch(env, { date: '2026-12-10', bricks: '100', materials: [{ name: 'Lime', quantity: '1' }, { name: ' lime ', quantity: '2' }] })).rejects.toThrow('once per day');
  });
});

describe('utility bills', () => {
  it('tracks received date, period, amount, last date to pay, part payments and last paid on', async () => {
    const { env, db } = await setup();
    const b = await saveBill(env, { type: 'electricity', billNo: 'E-77', billDate: '2026-12-05', periodFrom: '2026-11-01', periodTo: '2026-11-30', units: '4200', amount: '31500', dueDate: '2026-12-20' });
    expect((await getBillDetail(db, b.id as string, '2026-12-06'))!.bill).toMatchObject({ amountPaise: 3_150_000, status: 'unpaid', outstandingPaise: 3_150_000, unitsMilli: 4_200_000 });
    await recordBillPayment(env, { billId: b.id as string, date: '2026-12-15', amount: '10000' });
    await expect(recordBillPayment(env, { billId: b.id as string, date: '2026-12-16', amount: '21500.01' })).rejects.toThrow('more than the balance');
    let d = (await getBillDetail(db, b.id as string, '2026-12-21'))!;
    expect(d.bill).toMatchObject({ status: 'overdue', paidPaise: 1_000_000, outstandingPaise: 2_150_000, lastPaidOn: '2026-12-15' });
    const p2 = await recordBillPayment(env, { billId: b.id as string, date: '2026-12-22', amount: '21500', method: 'UPI' });
    d = (await getBillDetail(db, b.id as string, '2026-12-23'))!;
    expect(d.bill).toMatchObject({ status: 'paid', lastPaidOn: '2026-12-22' });
    await voidBillPayment(env, p2.id as string);
    expect((await getBillDetail(db, b.id as string, '2026-12-23'))!.bill.status).toBe('overdue');
    await restoreBillPayment(env, p2.id as string);
    await expect(saveBill(env, { id: b.id as string, type: 'electricity', billDate: '2026-12-05', amount: '100' })).rejects.toThrow('cannot be lower');
    await deleteBill(env, b.id as string);
    expect(await listBills(db, '2026-12-23')).toHaveLength(0);
    await restoreBill(env, b.id as string);
    expect(await listBills(db, '2026-12-23')).toHaveLength(1);
  });

  it('validates the period and amount; burn per day comes from the period share', async () => {
    const { env, db } = await setup();
    await expect(saveBill(env, { type: 'electricity', billDate: '2026-12-05', periodFrom: '2026-12-01', amount: '100' })).rejects.toThrow('both');
    await expect(saveBill(env, { type: 'electricity', billDate: '2026-12-05', periodFrom: '2026-12-10', periodTo: '2026-12-01', amount: '100' })).rejects.toThrow('after it starts');
    await expect(saveBill(env, { type: 'electricity', billDate: '2026-12-05', amount: '0' })).rejects.toThrow('amount');
    await saveBill(env, { type: 'electricity', billDate: '2027-01-02', periodFrom: '2026-12-01', periodTo: '2026-12-31', amount: '31000' });
    const s = await billsSummary(db, '2027-01-05', '2026-12-01', '2026-12-31');
    expect(s).toMatchObject({ costInRangePaise: 3_100_000, burnPerDayPaise: 100_000, outstandingPaise: 3_100_000 });
  });
});

describe('the costing report', () => {
  it('collects every cost for the range so the owner can pick what counts', async () => {
    const { env, db, bricks, flyAsh, cement } = await setup();
    await saveBatch(env, { date: '2026-12-10', productId: bricks, bricks: '10000', materials: [{ productId: flyAsh, quantity: '2', unitCost: '800' }, { productId: cement, quantity: '10', unitCost: '400' }] });
    const g = await saveGroup(env, { name: 'Crew', defaultRate: '0.80', unit: 'Brick', loadingRate: '150', loadingRatePer: 1000, loadingUnit: 'Brick' });
    await saveProduction(env, { groupId: g.id as string, date: '2026-12-10', quantity: '10000', labourers: '10' });
    await saveProduction(env, { groupId: g.id as string, date: '2026-12-10', quantity: '10000', labourers: '6', activity: 'removal' });
    await saveProduction(env, { groupId: g.id as string, date: '2026-12-10', quantity: '10000', labourers: '4', activity: 'loading' });
    await saveBill(env, { type: 'electricity', billDate: '2027-01-02', periodFrom: '2026-12-01', periodTo: '2026-12-31', amount: '31000' });
    await saveRow(env, 'expenses', { category: 'Rent', amount_paise: 200_000, expense_date: '2026-12-10', description: 'Yard' });
    await saveMaintenance(env, { date: '2026-12-10', category: 'machinery', asset: 'Brick press 1', item: 'Bearing replaced', parts: '300', service: '100' });
    const company = await saveRow(env, 'companies', { name: 'Shree Sai', state_code: '08', invoice_prefix: 'SSFA', invoice_number_format: '{PREFIX}/{FYS}/{SEQ}', invoice_seq_padding: 4 });
    await issueInvoice(env, { companyId: company.id as string, buyerName: 'ABC', buyerIdType: 'none', invoiceDate: '2026-12-10', paymentType: 'cash', syncInventory: false,
      items: [{ productId: bricks, name: 'Fly Ash Bricks', uom: 'Pcs', quantityMilli: 10_000_000, ratePaise: 250, taxCategory: 'taxable', gstRateBp: 500 }] });
    await saveProduction(env, { groupId: g.id as string, date: '2026-12-11', quantity: '1', activity: 'loading', ratePerUnit: '0.01' }); // outside the range below
    const trip = await saveRow(env, 'transport_trips', { trip_date: '2026-12-10', direction: 'outward', freight_paise: 50_000, quantity_milli: 0, has_bill: false, sync_inventory: false });
    expect(trip.id).toBeTruthy();

    const c = await brickCosting(db, '2026-12-10', '2026-12-10');
    expect(c).toMatchObject({ bricksMilli: 10_000_000, labourBricksMilli: 10_000_000, sellPerThousand: 250_000, bricksSoldMilli: 10_000_000 });
    expect(c.costs).toEqual({ materials: 560_000, labour: 800_000, loading: 150_000, electricity: 100_000, freight: 50_000, maintenance: 40_000, other: 200_000 });
    const pick = (include: CostKey[]) => computeCosting({ costs: c.costs, include, bricksMilli: c.bricksMilli, sellPerThousand: c.sellPerThousand });
    expect(pick(['materials', 'labour', 'electricity'])).toMatchObject({ costPerThousand: 146_000, marginPerThousand: 104_000 });
    expect(perBrickText(pick(['materials', 'labour', 'electricity']).costPerThousand)).toBe('1.460');
    expect(pick(['materials', 'labour', 'electricity', 'maintenance', 'loading', 'freight', 'other']).costPerThousand).toBe(190_000);
    // a whole month: the electricity share is the full month
    expect((await brickCosting(db, '2026-12-01', '2026-12-31')).costs.electricity).toBe(3_100_000);
  });
});

describe('maintenance', () => {
  it('amount is parts + service; paid status, next service and totals by machine', async () => {
    const { env, db } = await setup();
    const a = await saveMaintenance(env, { date: '2026-12-05', category: 'machinery', asset: 'Brick press 1', item: 'Bearing replaced', parts: '300', service: '100', engineerName: 'Ramesh', nextServiceDate: '2026-12-20' });
    await saveMaintenance(env, { date: '2026-12-08', category: 'vehicle', asset: 'Truck RJ14', item: 'Tyre', parts: '9000', paidOn: '2026-12-08', vendor: 'Sharma Tyres' });
    await saveMaintenance(env, { date: '2026-12-09', category: 'electrical', asset: 'brick press 1', item: 'Motor winding', service: '1500' });
    expect(a.amount_paise).toBe(40_000);
    const s = await maintenanceSummary(db, '2026-12-01', '2026-12-31', '2026-12-22');
    expect(s).toMatchObject({ totalPaise: 40_000 + 900_000 + 150_000, partsPaise: 930_000, servicePaise: 160_000, unpaidPaise: 190_000, jobs: 3 });
    expect(s.byAsset[0]).toMatchObject({ asset: 'Truck RJ14', paise: 900_000 });
    expect(s.byAsset.find((x) => x.asset.toLowerCase() === 'brick press 1')).toMatchObject({ paise: 190_000, jobs: 2 }); // same machine, different capitalisation
    expect(s.dueSoon).toEqual([expect.objectContaining({ item: 'Bearing replaced', overdue: true })]);
    expect((await listMaintenance(db, '2026-12-01', '2026-12-31', 'vehicle'))).toHaveLength(1);
    await deleteMaintenance(env, a.id as string);
    expect((await maintenanceSummary(db, '2026-12-01', '2026-12-31', '2026-12-22')).jobs).toBe(2);
    await restoreMaintenance(env, a.id as string);
    expect((await maintenanceSummary(db, '2026-12-01', '2026-12-31', '2026-12-22')).jobs).toBe(3);
  });
  it('validates the item, cost and dates', async () => {
    const { env } = await setup();
    await expect(saveMaintenance(env, { date: '2026-12-05', category: 'machinery', item: ' ', parts: '10' })).rejects.toThrow('what was repaired');
    await expect(saveMaintenance(env, { date: '2026-12-05', category: 'machinery', item: 'x' })).rejects.toThrow('Enter the cost');
    await expect(saveMaintenance(env, { date: '2026-12-05', category: 'machinery', item: 'x', parts: 'abc' })).rejects.toThrow('parts');
    await expect(saveMaintenance(env, { date: '2026-12-05', category: 'machinery', item: 'x', parts: '10', nextServiceDate: '2026-12-01' })).rejects.toThrow('after this job');
  });
});
