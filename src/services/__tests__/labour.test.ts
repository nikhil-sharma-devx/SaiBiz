import { randomUUID } from 'crypto';
import { runMigrations } from '@/db/migrate';
import { getRow, saveRow, type StoreEnv } from '@/db/rowStore';
import { createNodeDb } from '@/test-utils/nodeDb';
import { attendanceFor, groupLedger, groupSummaries, labourDashboard, listProduction, membersOfGroupOn, trend } from '@/repos/labourQueries';
import { stockLevels } from '@/repos/queries';
import { saveOpsSettings } from '../opsSettings';
import {
  addLabourPayment, saveAttendance, saveGroup, saveMember, saveProduction, transferMember, voidLabourPayment, voidProduction,
} from '../labourService';

async function setup() {
  const db = createNodeDb();
  await runMigrations(db);
  const env: StoreEnv = { db, clock: { now: () => new Date().toISOString() }, uuid: randomUUID, userId: 'u1' };
  const g = await saveGroup(env, { name: 'Group A', contactPerson: 'Ramesh', phone: '9999999999', defaultRate: '0.80', unit: 'Brick' });
  return { db, env, gid: g.id as string };
}

const bal = async (db: StoreEnv['db'], gid: string) => (await groupLedger(db, gid)).totals;

describe('group balance: earned - paid', () => {
  it('advance before production, then production, partial and excess payments carry forward', async () => {
    const { db, env, gid } = await setup();
    await addLabourPayment(env, { groupId: gid, date: '2026-12-21', amount: '5000', type: 'advance' });
    expect(await bal(db, gid)).toMatchObject({ balancePaise: -500_000, status: 'advance' });
    await saveProduction(env, { groupId: gid, date: '2026-12-22', quantity: '10000' }); // 10,000 x ₹0.80 = ₹8,000
    expect(await bal(db, gid)).toMatchObject({ earnedPaise: 800_000, balancePaise: 300_000, status: 'pending' });
    await addLabourPayment(env, { groupId: gid, date: '2026-12-23', amount: '2000', type: 'partial' });
    await addLabourPayment(env, { groupId: gid, date: '2026-12-24', amount: '10000' });
    expect(await bal(db, gid)).toMatchObject({ paidPaise: 1_700_000, balancePaise: -900_000, advancePaise: 900_000, lastPaymentDate: '2026-12-24' });
    // The advance is absorbed by the next production, not treated as an error.
    await saveProduction(env, { groupId: gid, date: '2026-12-25', quantity: '5000' });
    expect((await bal(db, gid)).balancePaise).toBe(-500_000);
  });

  it('production without any payment is all pending; same-day multiple payments are fine', async () => {
    const { db, env, gid } = await setup();
    await saveProduction(env, { groupId: gid, date: '2026-12-22', quantity: '9000' });
    expect(await bal(db, gid)).toMatchObject({ pendingPaise: 720_000, status: 'pending' });
    await addLabourPayment(env, { groupId: gid, date: '2026-12-22', amount: '1000' });
    await addLabourPayment(env, { groupId: gid, date: '2026-12-22', amount: '1000' });
    expect((await bal(db, gid)).balancePaise).toBe(520_000);
    await addLabourPayment(env, { groupId: gid, date: '2026-12-23', amount: '5200', type: 'settlement' });
    expect(await bal(db, gid)).toMatchObject({ balancePaise: 0, status: 'settled' });
  });

  it('keeps each group independent', async () => {
    const { db, env, gid } = await setup();
    const b = (await saveGroup(env, { name: 'Group B', defaultRate: '1', unit: 'Brick' })).id as string;
    await saveProduction(env, { groupId: gid, date: '2026-12-22', quantity: '1000' });
    await addLabourPayment(env, { groupId: b, date: '2026-12-22', amount: '300' });
    expect((await bal(db, gid)).balancePaise).toBe(80_000);
    expect((await bal(db, b)).balancePaise).toBe(-30_000);
    const sums = await groupSummaries(db, '2026-12-22');
    expect(sums.find((s) => s.id === gid)).toMatchObject({ todayQtyMilli: 1_000_000, todayCostPaise: 80_000 });
  });

  it('voiding a payment recalculates the balance', async () => {
    const { db, env, gid } = await setup();
    const p = await addLabourPayment(env, { groupId: gid, date: '2026-12-22', amount: '100' });
    await voidLabourPayment(env, p.id as string);
    expect((await bal(db, gid)).paidPaise).toBe(0);
    expect((await groupLedger(db, gid)).rows).toHaveLength(0);
  });

  it('ledger filters hide rows but keep the true running balance', async () => {
    const { db, env, gid } = await setup();
    await saveProduction(env, { groupId: gid, date: '2026-12-01', quantity: '1000' });
    await addLabourPayment(env, { groupId: gid, date: '2026-12-20', amount: '300' });
    const only = await groupLedger(db, gid, { from: '2026-12-10', type: 'payment' });
    expect(only.rows).toHaveLength(1);
    expect(only.rows[0]!.balancePaise).toBe(80_000 - 30_000);
  });
});

describe('production entries and rates', () => {
  it('stores the rate in force; changing the default later does not change history; an override applies to one entry', async () => {
    const { db, env, gid } = await setup();
    const e1 = await saveProduction(env, { groupId: gid, date: '2026-12-21', quantity: '1000' });
    await saveGroup(env, { name: 'Group A', defaultRate: '0.90', unit: 'Brick' }, gid);
    const e2 = await saveProduction(env, { groupId: gid, date: '2026-12-22', quantity: '1000' });
    const e3 = await saveProduction(env, { groupId: gid, date: '2026-12-23', quantity: '1000', ratePerUnit: '1.25' });
    expect([e1, e2, e3].map((e) => e.cost_paise)).toEqual([80_000, 90_000, 125_000]);
    expect((await bal(db, gid)).earnedPaise).toBe(295_000);
  });

  it('the hourly example totals ₹8,000 for 10,000 bricks across four entries in a day', async () => {
    const { db, env, gid } = await setup();
    for (const [s, e, q] of [['09:00', '11:00', '2000'], ['11:00', '13:00', '2500'], ['14:00', '16:00', '3000'], ['16:00', '18:00', '2500']] as const) {
      await saveProduction(env, { groupId: gid, date: '2026-12-21', quantity: q, startTime: s, endTime: e, labourers: '10' });
    }
    const rows = await listProduction(db, { from: '2026-12-21', to: '2026-12-21' });
    expect(rows).toHaveLength(4);
    expect(rows.reduce((a, r) => a + r.costPaise, 0)).toBe(800_000);
    expect(rows.reduce((a, r) => a + r.quantityMilli, 0)).toBe(10_000_000);
  });

  it('editing a historical entry recalculates the balance', async () => {
    const { db, env, gid } = await setup();
    const e = await saveProduction(env, { groupId: gid, date: '2026-12-21', quantity: '1000' });
    await addLabourPayment(env, { groupId: gid, date: '2026-12-22', amount: '800' });
    expect((await bal(db, gid)).balancePaise).toBe(0);
    await saveProduction(env, { id: e.id as string, groupId: gid, date: '2026-12-21', quantity: '1500', ratePerUnit: '0.80' });
    expect((await bal(db, gid)).balancePaise).toBe(40_000);
    await voidProduction(env, e.id as string);
    expect((await bal(db, gid)).balancePaise).toBe(-80_000);
  });

  it('validates quantity, rate and times; defaults labourers from attendance', async () => {
    const { env, gid } = await setup();
    await expect(saveProduction(env, { groupId: gid, date: '2026-12-21', quantity: '0' })).rejects.toThrow('quantity');
    await expect(saveProduction(env, { groupId: gid, date: '2026-12-21', quantity: '10', ratePerUnit: '0' })).rejects.toThrow('rate');
    await expect(saveProduction(env, { groupId: gid, date: '2026-12-21', quantity: '10', startTime: '13:00', endTime: '11:00' })).rejects.toThrow('after the start');
    const m = await saveMember(env, { name: 'Sita', groupId: gid, joinedDate: '2026-12-01' });
    await saveAttendance(env, { groupId: gid, date: '2026-12-21', rows: [{ memberId: m.id as string, present: true }, { workerName: 'Temp Raju', present: true }] });
    const e = await saveProduction(env, { groupId: gid, date: '2026-12-21', quantity: '10' });
    expect(e.labourers_present).toBe(2);
  });

  it('trend buckets by day, week and month', async () => {
    const { db, env, gid } = await setup();
    await saveProduction(env, { groupId: gid, date: '2026-12-21', quantity: '100' });
    await saveProduction(env, { groupId: gid, date: '2026-12-27', quantity: '200' });
    await saveProduction(env, { groupId: gid, date: '2026-12-28', quantity: '300' });
    await addLabourPayment(env, { groupId: gid, date: '2026-12-28', amount: '10' });
    expect((await trend(db, '2026-12-21', '2026-12-28', 'week')).map((p) => [p.key, p.qtyMilli])).toEqual([['2026-12-21', 300_000], ['2026-12-28', 300_000]]);
    expect((await trend(db, '2026-12-21', '2026-12-28', 'month'))[0]).toMatchObject({ key: '2026-12', qtyMilli: 600_000, paidPaise: 1000 });
    expect(await trend(db, '2026-12-21', '2026-12-28', 'day')).toHaveLength(8);
  });
});

describe('members, attendance and transfers', () => {
  it('attendance is stored per day and never changes what the group earns', async () => {
    const { db, env, gid } = await setup();
    const a = await saveMember(env, { name: 'A', groupId: gid, joinedDate: '2026-12-01' });
    const b = await saveMember(env, { name: 'B', groupId: gid, joinedDate: '2026-12-01' });
    const present = await saveAttendance(env, { groupId: gid, date: '2026-12-21', rows: [
      { memberId: a.id as string, present: true, minutes: 480 }, { memberId: b.id as string, present: false, remarks: 'Sick' }, { workerName: 'Temp', present: true },
    ] });
    expect(present).toBe(2);
    expect(await attendanceFor(db, gid, '2026-12-21')).toHaveLength(3);
    await saveAttendance(env, { groupId: gid, date: '2026-12-21', rows: [{ memberId: a.id as string, present: true }] }); // re-save replaces the day
    expect(await attendanceFor(db, gid, '2026-12-21')).toHaveLength(1);
    expect((await bal(db, gid)).earnedPaise).toBe(0);
    await expect(saveAttendance(env, { groupId: gid, date: '2026-12-21', rows: [{ workerName: ' ', present: true }] })).rejects.toThrow('name');
  });

  it('transferring a member keeps the old group history intact', async () => {
    const { db, env, gid } = await setup();
    const b = (await saveGroup(env, { name: 'Group B', defaultRate: '1', unit: 'Brick' })).id as string;
    const m = await saveMember(env, { name: 'Sita', groupId: gid, joinedDate: '2026-12-01' });
    await transferMember(env, m.id as string, b, '2026-12-15');
    expect((await membersOfGroupOn(db, gid, '2026-12-14')).map((x) => x.name)).toEqual(['Sita']);
    expect(await membersOfGroupOn(db, gid, '2026-12-15')).toEqual([]);
    expect((await membersOfGroupOn(db, b, '2026-12-15')).map((x) => x.name)).toEqual(['Sita']);
    expect(await membersOfGroupOn(db, b, '2026-12-14')).toEqual([]);
    await expect(transferMember(env, m.id as string, gid, '2026-12-10')).rejects.toThrow('before the member joined');
  });

  it('dashboard answers the daily questions', async () => {
    const { db, env, gid } = await setup();
    const m = await saveMember(env, { name: 'A', groupId: gid, joinedDate: '2026-12-01' });
    await saveAttendance(env, { groupId: gid, date: '2026-12-21', rows: [{ memberId: m.id as string, present: true }] });
    await saveProduction(env, { groupId: gid, date: '2026-12-21', quantity: '10000' });
    await addLabourPayment(env, { groupId: gid, date: '2026-12-21', amount: '3000' });
    expect(await labourDashboard(db, '2026-12-21')).toMatchObject({ activeGroups: 1, members: 1, presentToday: 1, todayQtyMilli: 10_000_000, todayCostPaise: 800_000, outstandingPaise: 500_000, advancePaise: 0 });
  });
});

describe('link production with inventory', () => {
  const brick = (env: StoreEnv) => saveRow(env, 'products', { name: 'Fly Ash Brick', uom: 'Pcs', track_inventory: false });

  it('does not touch stock when the link is off (default)', async () => {
    const { db, env, gid } = await setup();
    const p = await brick(env);
    await saveProduction(env, { groupId: gid, date: '2026-12-21', quantity: '10000', productId: p.id as string });
    expect(await stockLevels(db)).toHaveLength(0);
  });

  it('adds stock once when on, follows edits by the difference, and removes it on delete', async () => {
    const { db, env, gid } = await setup();
    await saveOpsSettings(env, { linkProduction: true });
    const p = await brick(env);
    const e = await saveProduction(env, { groupId: gid, date: '2026-12-21', quantity: '10000', productId: p.id as string });
    expect((await stockLevels(db))[0]).toMatchObject({ producedMilli: 10_000_000, remainingMilli: 10_000_000 });
    await saveProduction(env, { id: e.id as string, groupId: gid, date: '2026-12-21', quantity: '12000', productId: p.id as string }); // save again: no duplicate
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(12_000_000);
    expect(await db.all(`SELECT id FROM stock_movements WHERE production_id=? AND deleted_at IS NULL`, [e.id as string])).toHaveLength(1);
    await voidProduction(env, e.id as string);
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(0);
  });

  it('turning the link off later does not change stock already recorded', async () => {
    const { db, env, gid } = await setup();
    await saveOpsSettings(env, { linkProduction: true });
    const p = await brick(env);
    await saveProduction(env, { groupId: gid, date: '2026-12-21', quantity: '1000', productId: p.id as string });
    await saveOpsSettings(env, { linkProduction: false });
    await saveProduction(env, { groupId: gid, date: '2026-12-22', quantity: '500', productId: p.id as string });
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(1_000_000);
  });

  it('blocks deleting production that was already sold unless negative stock is allowed', async () => {
    const { db, env, gid } = await setup();
    await saveOpsSettings(env, { linkProduction: true });
    const p = await brick(env);
    const e = await saveProduction(env, { groupId: gid, date: '2026-12-21', quantity: '1000', productId: p.id as string });
    await saveRow(env, 'stock_movements', { product_id: p.id, movement_type: 'manual_out', quantity_milli: -900_000, movement_date: '2026-12-22' });
    await expect(voidProduction(env, e.id as string)).rejects.toThrow('Not enough stock');
    await saveOpsSettings(env, { allowNegativeStock: true });
    await voidProduction(env, e.id as string);
    expect((await getRow(db, 'products', p.id as string))!.track_inventory).toBe(true);
  });
});
