import { randomUUID } from 'crypto';
import { runMigrations } from '@/db/migrate';
import type { StoreEnv } from '@/db/rowStore';
import { createNodeDb } from '@/test-utils/nodeDb';
import { labourLedger, labourSummaries } from '@/repos/labourQueries';
import { addPayment, addWork, parseBricks, saveLabourer, voidEntry } from '../labourService';

async function setup() {
  const db = createNodeDb();
  await runMigrations(db);
  const env: StoreEnv = { db, clock: { now: () => new Date().toISOString() }, uuid: randomUUID, userId: 'u1' };
  const l = await saveLabourer(env, { name: 'Ramesh', phone: '9999999999', ratePerBrick: '1.50' });
  return { db, env, id: l.id as string };
}

describe('labour per brick', () => {
  it('earns bricks × rate and tracks what is paid and what is still owed', async () => {
    const { db, env, id } = await setup();
    await addWork(env, { labourerId: id, date: '2026-06-01', bricks: '1,000' });          // 1000 × ₹1.50 = ₹1,500
    await addWork(env, { labourerId: id, date: '2026-06-02', bricks: '2000', ratePerBrick: '2' }); // 2000 × ₹2 = ₹4,000
    await addPayment(env, { labourerId: id, date: '2026-06-03', amount: '2000' });
    const [s] = await labourSummaries(db);
    expect(s).toMatchObject({ name: 'Ramesh', bricks: 3000, earnedPaise: 550_000, paidPaise: 200_000, balancePaise: 350_000 });
  });

  it('shows an advance as a negative balance', async () => {
    const { db, env, id } = await setup();
    await addPayment(env, { labourerId: id, date: '2026-06-03', amount: '500' });
    expect((await labourSummaries(db))[0]!.balancePaise).toBe(-50_000);
  });

  it('removing an entry recalculates the balance and keeps the ledger newest first', async () => {
    const { db, env, id } = await setup();
    const w = await addWork(env, { labourerId: id, date: '2026-06-01', bricks: '100' });
    await addWork(env, { labourerId: id, date: '2026-06-05', bricks: '200' });
    await voidEntry(env, w.id as string);
    expect((await labourSummaries(db))[0]!.earnedPaise).toBe(30_000);
    expect((await labourLedger(db, id)).map((e) => e.entry_date)).toEqual(['2026-06-05']);
  });

  it('validates bricks, rate, amount and date', async () => {
    const { env, id } = await setup();
    await expect(addWork(env, { labourerId: id, date: '2026-06-01', bricks: '0' })).rejects.toThrow('number of bricks');
    await expect(addWork(env, { labourerId: id, date: '2026-06-01', bricks: '12.5' })).rejects.toThrow('number of bricks');
    await expect(addWork(env, { labourerId: id, date: 'x', bricks: '10' })).rejects.toThrow('valid date');
    await expect(addPayment(env, { labourerId: id, date: '2026-06-01', amount: '0' })).rejects.toThrow('amount paid');
    const noRate = await saveLabourer(env, { name: 'Sita', ratePerBrick: '' });
    await expect(addWork(env, { labourerId: noRate.id as string, date: '2026-06-01', bricks: '10' })).rejects.toThrow('rate per brick');
    await expect(saveLabourer(env, { name: ' ', ratePerBrick: '1' })).rejects.toThrow('name');
  });

  it('parses whole-brick counts only', () => {
    expect(parseBricks('1,250')).toBe(1250);
    expect(parseBricks('1.5')).toBeNull();
    expect(parseBricks('')).toBeNull();
  });
});
