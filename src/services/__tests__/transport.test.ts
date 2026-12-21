import { randomUUID } from 'crypto';
import { runMigrations } from '@/db/migrate';
import { getRow, saveRow, type StoreEnv } from '@/db/rowStore';
import { createNodeDb } from '@/test-utils/nodeDb';
import { groupLedger, groupSummaries, listProduction } from '@/repos/labourQueries';
import { getTripDetail, listTrips, listVehicles, transportSummary } from '@/repos/transportQueries';
import { stockLevels } from '@/repos/queries';
import { productionCostPaise } from '@/domain/labourLedger';
import { loadPercent, tripPayStatus } from '@/domain/transport';
import { saveOpsSettings } from '../opsSettings';
import { addStockMovement } from '../masterData';
import { addLabourPayment, restoreProduction, saveGroup, saveProduction, voidProduction } from '../labourService';
import { saveDraft } from '../invoiceService';
import { deleteTrip, recordTripPayment, restoreTrip, restoreTripPayment, saveTrip, saveVehicle, voidTripPayment, type TripInput } from '../transportService';

async function setup() {
  const db = createNodeDb();
  await runMigrations(db);
  const env: StoreEnv = { db, clock: { now: () => new Date().toISOString() }, uuid: randomUUID, userId: 'u1' };
  const hired = await saveVehicle(env, { vehicleType: 'truck', registrationNo: 'rj14 ga 1234', capacity: '10', capacityUnit: 'Ton', ownerType: 'hired', transporterName: 'Sharma Transport' });
  const prod = await saveRow(env, 'products', { name: 'Fly Ash Bricks', uom: 'Pcs', track_inventory: true });
  await addStockMovement(env, { productId: prod.id as string, type: 'production', quantity: '5000', date: '2026-12-01' });
  return { db, env, vehicleId: hired.id as string, productId: prod.id as string };
}
const trip = (over: Partial<TripInput> = {}): TripInput => ({ date: '2026-12-10', direction: 'outward', freight: '2500', ...over });
const stock = async (db: StoreEnv['db']) => (await stockLevels(db))[0]!.remainingMilli;

describe('domain', () => {
  it('trip payment status: unpaid, partial, paid, overdue, no cost', () => {
    expect(tripPayStatus(250_000, 0, null, '2026-12-20')).toMatchObject({ status: 'unpaid', outstandingPaise: 250_000 });
    expect(tripPayStatus(250_000, 100_000, '2026-12-25', '2026-12-20')).toMatchObject({ status: 'partial', outstandingPaise: 150_000 });
    expect(tripPayStatus(250_000, 250_000, '2026-12-01', '2026-12-20')).toMatchObject({ status: 'paid', outstandingPaise: 0 });
    expect(tripPayStatus(250_000, 0, '2026-12-19', '2026-12-20').status).toBe('overdue');
    expect(tripPayStatus(250_000, 0, '2026-12-20', '2026-12-20').status).toBe('unpaid'); // due today is not late yet
    expect(tripPayStatus(0, 0, null, '2026-12-20').status).toBe('no_cost');
  });
  it('load percent of capacity', () => {
    expect(loadPercent(8_000, 10_000)).toBe(80);
    expect(loadPercent(8_000, 0)).toBeNull();
  });
  it('labour cost: per unit and per 1000 are exact', () => {
    expect(productionCostPaise(12_500_000, 15_000, 1000)).toBe(187_500); // 12,500 bricks @ ₹150 per 1000 = ₹1,875.00
    expect(productionCostPaise(1_000, 80)).toBe(80);                     // 1 brick @ ₹0.80
    expect(productionCostPaise(333, 15_000, 1000)).toBe(5);              // 0.333 bricks rounds to the nearest paisa
    expect(() => productionCostPaise(1000, 100, 0)).toThrow();
  });
});

describe('vehicles', () => {
  it('saves type, capacity and owner; a hired vehicle needs the transporter name; numbers are unique', async () => {
    const { env, db } = await setup();
    const [v] = await listVehicles(db);
    expect(v).toMatchObject({ vehicleType: 'truck', registrationNo: 'RJ14 GA 1234', capacityText: '10 Ton', ownerType: 'hired', transporterName: 'Sharma Transport' });
    await expect(saveVehicle(env, { vehicleType: 'tractor', ownerType: 'hired' })).rejects.toThrow('transporter');
    await expect(saveVehicle(env, { vehicleType: 'canter', registrationNo: 'RJ14 GA 1234', ownerType: 'own' })).rejects.toThrow('already saved');
    await expect(saveVehicle(env, { vehicleType: 'canter', capacity: 'abc', ownerType: 'own' })).rejects.toThrow('capacity');
  });
});

describe('trips and payments', () => {
  it('cost and payments: part payment now, rest on a later date, never more than the cost', async () => {
    const { env, db, vehicleId } = await setup();
    const t = await saveTrip(env, trip({ vehicleId, dueDate: '2026-12-31', partyName: 'ABC Traders' }));
    expect((await getTripDetail(db, t.id as string, '2026-12-11'))!.trip).toMatchObject({ freightPaise: 250_000, status: 'unpaid', outstandingPaise: 250_000, hasBill: false, transporter: 'Sharma Transport' });
    await recordTripPayment(env, { tripId: t.id as string, date: '2026-12-11', amount: '1000' });
    expect((await getTripDetail(db, t.id as string, '2026-12-11'))!.trip).toMatchObject({ status: 'partial', paidPaise: 100_000, outstandingPaise: 150_000 });
    await expect(recordTripPayment(env, { tripId: t.id as string, date: '2026-12-12', amount: '1500.01' })).rejects.toThrow('more than the balance');
    await recordTripPayment(env, { tripId: t.id as string, date: '2026-12-20', amount: '1500', method: 'UPI', reference: 'UTR9' });
    const d = (await getTripDetail(db, t.id as string, '2026-12-21'))!;
    expect(d.trip).toMatchObject({ status: 'paid', outstandingPaise: 0 });
    expect(d.payments.map((p) => p.amountPaise)).toEqual([100_000, 150_000]);
  });

  it('a trip with no cost has nothing to pay; payments need a cost first; cost cannot drop below what was paid', async () => {
    const { env, vehicleId } = await setup();
    const free = await saveTrip(env, trip({ vehicleId, freight: '' }));
    await expect(recordTripPayment(env, { tripId: free.id as string, date: '2026-12-11', amount: '100' })).rejects.toThrow('cost');
    const t = await saveTrip(env, trip({ vehicleId }));
    await recordTripPayment(env, { tripId: t.id as string, date: '2026-12-11', amount: '2000' });
    await expect(saveTrip(env, trip({ id: t.id as string, vehicleId, freight: '1500' }))).rejects.toThrow('cannot be lower');
    await expect(saveTrip(env, trip({ id: t.id as string, vehicleId, freight: '0' }))).rejects.toThrow('payments');
    await saveTrip(env, trip({ id: t.id as string, vehicleId, freight: '3000' }));
  });

  it('void and restore a payment', async () => {
    const { env, db, vehicleId } = await setup();
    const t = await saveTrip(env, trip({ vehicleId }));
    const p = await recordTripPayment(env, { tripId: t.id as string, date: '2026-12-11', amount: '2500' });
    await voidTripPayment(env, p.id as string);
    expect((await getTripDetail(db, t.id as string, '2026-12-12'))!.trip.status).toBe('unpaid');
    await restoreTripPayment(env, p.id as string);
    expect((await getTripDetail(db, t.id as string, '2026-12-12'))!.trip.status).toBe('paid');
  });

  it('summary shows what is owed per transporter and what is overdue', async () => {
    const { env, db, vehicleId } = await setup();
    const own = await saveVehicle(env, { vehicleType: 'tractor', registrationNo: 'RJ14 TR 1', ownerType: 'own' });
    await saveTrip(env, trip({ vehicleId, dueDate: '2026-12-15' }));                                   // 2,500 overdue on 12-20
    await saveTrip(env, trip({ vehicleId: own.id as string, freight: '400' }));
    const s = await transportSummary(db, '2026-12-20');
    expect(s).toMatchObject({ tripCount: 2, freightPaise: 290_000, outstandingPaise: 290_000, overduePaise: 250_000 });
    expect(s.byTransporter[0]).toMatchObject({ name: 'Sharma Transport', outstandingPaise: 250_000 });
    expect((await listTrips(db, '2026-12-20', { status: 'unpaid' }))).toHaveLength(2);
  });
});

describe('inventory sync on trips', () => {
  it('a standalone delivery takes stock out by default and follows edits, delete and undo', async () => {
    const { env, db, vehicleId, productId } = await setup();
    const t = await saveTrip(env, trip({ vehicleId, productId, quantity: '1200' }));
    expect(await stock(db)).toBe(3_800_000);
    await saveTrip(env, trip({ id: t.id as string, vehicleId, productId, quantity: '1500' }));
    expect(await stock(db)).toBe(3_500_000);
    await deleteTrip(env, t.id as string);
    expect(await stock(db)).toBe(5_000_000);
    await restoreTrip(env, t.id as string);
    expect(await stock(db)).toBe(3_500_000);
  });

  it('refuses a delivery bigger than the stock, and an incoming trip adds stock', async () => {
    const { env, db, vehicleId, productId } = await setup();
    await expect(saveTrip(env, trip({ vehicleId, productId, quantity: '6000' }))).rejects.toThrow('Not enough stock');
    await saveTrip(env, trip({ direction: 'inward', vehicleId, productId, quantity: '800' }));
    expect(await stock(db)).toBe(5_800_000);
  });

  it('trips linked to an invoice never move stock (the invoice already does)', async () => {
    const { env, db, vehicleId, productId } = await setup();
    const co = await saveRow(env, 'companies', { name: 'Shree Sai', state_code: '08', invoice_prefix: 'SSFA', invoice_number_format: '{PREFIX}/{FYS}/{SEQ}', invoice_seq_padding: 4 });
    const invId = await saveDraft(env, { companyId: co.id as string, buyerName: 'ABC Traders', buyerIdType: 'none', invoiceDate: '2026-12-10', paymentType: 'cash', items: [{ name: 'Bricks', uom: 'Pcs', quantityMilli: 1000, ratePaise: 500, taxCategory: 'taxable', gstRateBp: 500 }] });
    const t = await saveTrip(env, trip({ vehicleId, productId, quantity: '1200', invoiceId: invId }));
    expect(await stock(db)).toBe(5_000_000);
    expect(t.sync_inventory).toBe(false);
    expect(t.party_name).toBe('ABC Traders');
  });

  it('the switch can be turned off per trip or globally in settings', async () => {
    const { env, db, vehicleId, productId } = await setup();
    await saveTrip(env, trip({ vehicleId, productId, quantity: '100', syncInventory: false }));
    expect(await stock(db)).toBe(5_000_000);
    await saveOpsSettings(env, { linkTransport: false });
    await saveTrip(env, trip({ vehicleId, productId, quantity: '100' }));
    expect(await stock(db)).toBe(5_000_000);
  });
});

describe('one crew, different work on different days', () => {
  const crew = (env: StoreEnv) => saveGroup(env, { name: 'Crew A', defaultRate: '0.80', unit: 'Brick', loadingRate: '150', loadingRatePer: 1000, loadingUnit: 'Brick' });

  it('10 make bricks, next day 6 remove them (no extra pay) and 4 load (own rate): every total is exact', async () => {
    const { env, db, productId } = await setup();
    await saveOpsSettings(env, { linkProduction: true });
    const g = await crew(env);
    const make = await saveProduction(env, { groupId: g.id as string, date: '2026-12-10', quantity: '10000', labourers: '10', productId, activity: 'production' });
    const remove = await saveProduction(env, { groupId: g.id as string, date: '2026-12-11', quantity: '10000', labourers: '6', activity: 'removal' });
    const load = await saveProduction(env, { groupId: g.id as string, date: '2026-12-11', quantity: '12500', labourers: '4', activity: 'loading' });
    expect(make).toMatchObject({ cost_paise: 800_000, labourers_present: 10, activity: 'production' });
    expect(remove).toMatchObject({ cost_paise: 0, rate_paise: 0, labourers_present: 6, activity: 'removal' });
    expect(load).toMatchObject({ cost_paise: 187_500, rate_per: 1000, labourers_present: 4, activity: 'loading', product_id: null });
    // Only making bricks touched stock; removing and loading did not.
    expect(await stock(db)).toBe(15_000_000);
    await addLabourPayment(env, { groupId: g.id as string, date: '2026-12-12', amount: '5000' });
    const l = await groupLedger(db, g.id as string);
    expect(l.totals).toMatchObject({ earnedPaise: 987_500, paidPaise: 500_000, balancePaise: 487_500 });
    expect(l.rows.map((r) => r.description).join('|')).toContain('Bricks removed (included) · 10,000 Brick');
    const summary = (await groupSummaries(db, '2026-12-11'))[0]!;
    expect(summary.todayQtyMilli).toBe(0); // quantity counts bricks made only, never removed or loaded
    expect(summary.todayCostPaise).toBe(187_500);
    expect(summary.todayWork.map((w) => `${w.activity}:${w.labourers}`).sort()).toEqual(['loading:4', 'removal:6']);
  });

  it('loading needs a rate; a trip link shows up on the trip; unloading uses the same rate', async () => {
    const { env, db, vehicleId } = await setup();
    const bare = await saveGroup(env, { name: 'No loading rate', defaultRate: '1', unit: 'Brick' });
    await expect(saveProduction(env, { groupId: bare.id as string, date: '2026-12-10', quantity: '100', activity: 'unloading' })).rejects.toThrow('loading / unloading rate');
    const g = await crew(env);
    const t = await saveTrip(env, trip({ vehicleId }));
    await saveProduction(env, { groupId: g.id as string, date: '2026-12-10', quantity: '3000', activity: 'unloading', tripId: t.id as string });
    const d = (await getTripDetail(db, t.id as string, '2026-12-11'))!;
    expect(d.labour).toHaveLength(1);
    expect(d.labourCostPaise).toBe(45_000);
  });

  it('a per-trip loading rate and a custom rate on one entry', async () => {
    const { env } = await setup();
    const g = await saveGroup(env, { name: 'Trip loaders', defaultRate: '1', unit: 'Brick', loadingRate: '300', loadingUnit: 'Trip' });
    const a = await saveProduction(env, { groupId: g.id as string, date: '2026-12-10', quantity: '3', activity: 'loading' });
    expect(a).toMatchObject({ cost_paise: 90_000, unit: 'Trip' });
    const b = await saveProduction(env, { groupId: g.id as string, date: '2026-12-10', quantity: '2', activity: 'loading', ratePerUnit: '350' });
    expect(b.cost_paise).toBe(70_000);
  });

  it('editing keeps the rate basis; changing an entry from making to removing zeroes its pay; void and undo work', async () => {
    const { env, db } = await setup();
    const g = await crew(env);
    const e = await saveProduction(env, { groupId: g.id as string, date: '2026-12-10', quantity: '10000', activity: 'loading' });
    await saveGroup(env, { name: 'Crew A', defaultRate: '0.80', unit: 'Brick', loadingRate: '150', loadingRatePer: 1, loadingUnit: 'Brick' }, g.id as string);
    const e2 = await saveProduction(env, { id: e.id as string, groupId: g.id as string, date: '2026-12-10', quantity: '20000', activity: 'loading' });
    expect(e2).toMatchObject({ rate_per: 1000, cost_paise: 300_000 });
    await voidProduction(env, e.id as string);
    expect((await listProduction(db)).length).toBe(0);
    await restoreProduction(env, e.id as string);
    expect((await groupLedger(db, g.id as string)).totals.earnedPaise).toBe(300_000);
    const e3 = await saveProduction(env, { id: e.id as string, groupId: g.id as string, date: '2026-12-10', quantity: '20000', activity: 'removal' });
    expect(e3.cost_paise).toBe(0);
  });

  it('deleting a trip detaches labour entries without changing what the crew is owed', async () => {
    const { env, db, vehicleId } = await setup();
    const g = await crew(env);
    const t = await saveTrip(env, trip({ vehicleId }));
    const e = await saveProduction(env, { groupId: g.id as string, date: '2026-12-10', quantity: '10000', activity: 'loading', tripId: t.id as string });
    await deleteTrip(env, t.id as string);
    expect((await getRow(db, 'production_entries', e.id as string))!.trip_id).toBeNull();
    expect((await groupLedger(db, g.id as string)).totals.earnedPaise).toBe(150_000);
  });
});
