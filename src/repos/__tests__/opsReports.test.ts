import { randomUUID } from 'crypto';
import { runMigrations } from '@/db/migrate';
import { saveRow, type StoreEnv } from '@/db/rowStore';
import { createNodeDb } from '@/test-utils/nodeDb';
import { addStockMovement } from '@/services/masterData';
import { addLabourPayment, saveAttendance, saveGroup, saveMember, saveProduction } from '@/services/labourService';
import { saveOpsSettings } from '@/services/opsSettings';
import { buildOpsReport, OPS_REPORTS } from '../opsReports';

const R = { from: '2026-12-01', to: '2026-12-31' };
async function setup() {
  const db = createNodeDb();
  await runMigrations(db);
  const env: StoreEnv = { db, clock: { now: () => new Date().toISOString() }, uuid: randomUUID, userId: 'u1' };
  const gid = (await saveGroup(env, { name: 'Group A', defaultRate: '0.80', unit: 'Brick' })).id as string;
  return { db, env, gid };
}

describe('labour / production / inventory reports', () => {
  it('every report builds on an empty database', async () => {
    const { db } = await setup();
    for (const d of OPS_REPORTS) await expect(buildOpsReport(db, d.key, R, '2026-12-21', {})).resolves.toMatchObject({ title: d.label });
  });

  it('ledger report shows the running balance and period totals', async () => {
    const { db, env, gid } = await setup();
    await addLabourPayment(env, { groupId: gid, date: '2026-12-21', amount: '5000', type: 'advance' });
    await saveProduction(env, { groupId: gid, date: '2026-12-22', quantity: '10000' });
    const rep = await buildOpsReport(db, 'ledger', R, '2026-12-25', { groupId: gid });
    expect(rep.rows.map((r) => r[4])).toEqual([-500_000, 300_000]);
    expect(rep.totals).toEqual(['Period total', '', 800_000, 500_000, 300_000]);
  });

  it('pending and advance reports split groups by balance sign', async () => {
    const { db, env, gid } = await setup();
    const b = (await saveGroup(env, { name: 'Group B', defaultRate: '1', unit: 'Brick' })).id as string;
    await saveProduction(env, { groupId: gid, date: '2026-12-22', quantity: '1000' });
    await addLabourPayment(env, { groupId: b, date: '2026-12-22', amount: '90' });
    expect((await buildOpsReport(db, 'pending', R, '2026-12-25')).rows).toEqual([['Group A', 80_000, '—']]);
    expect((await buildOpsReport(db, 'advance', R, '2026-12-25')).rows).toEqual([['Group B', 9_000, '2026-12-22']]);
  });

  it('production reports total quantity, cost, and the average per working day', async () => {
    const { db, env, gid } = await setup();
    await saveProduction(env, { groupId: gid, date: '2026-12-21', quantity: '10000' });
    await saveProduction(env, { groupId: gid, date: '2026-12-22', quantity: '12000' });
    const daily = await buildOpsReport(db, 'prod_daily', R, '2026-12-25');
    expect(daily.totals).toEqual(['Total', 2, 22_000_000, 1_760_000]);
    expect(daily.subtitle).toContain('average 11,000 per working day');
    expect((await buildOpsReport(db, 'prod_group', R, '2026-12-25')).rows[0]).toEqual(['Group A', 2, 22_000_000, 11_000_000]);
    expect((await buildOpsReport(db, 'prod_cost', R, '2026-12-25')).rows[0]).toEqual(['Group A', 22_000_000, 80, 1_760_000]);
  });

  it('attendance reports count present and absent per day and per person', async () => {
    const { db, env, gid } = await setup();
    const a = await saveMember(env, { name: 'Asha', groupId: gid, joinedDate: '2026-12-01' });
    const b = await saveMember(env, { name: 'Bela', groupId: gid, joinedDate: '2026-12-01' });
    await saveAttendance(env, { groupId: gid, date: '2026-12-21', rows: [{ memberId: a.id as string, present: true, minutes: 480 }, { memberId: b.id as string, present: false }, { workerName: 'Temp', present: true }] });
    expect((await buildOpsReport(db, 'att_daily', R, '2026-12-25')).rows).toEqual([['2026-12-21', 'Group A', 2, 1, 1]]);
    const mem = (await buildOpsReport(db, 'att_member', R, '2026-12-25')).rows;
    expect(mem.find((r) => r[0] === 'Asha')).toEqual(['Asha', 1, 0, 8]);
    expect(mem.find((r) => r[0] === 'Bela')).toEqual(['Bela', 0, 1, 0]);
  });

  it('daily stock report follows Closing = Opening + Produced − Sold with the right opening each day', async () => {
    const { db, env, gid } = await setup();
    await saveOpsSettings(env, { linkProduction: true });
    const p = await saveRow(env, 'products', { name: 'Brick', uom: 'Pcs', track_inventory: true });
    const pid = p.id as string;
    await addStockMovement(env, { productId: pid, type: 'opening', quantity: '20000', date: '2026-11-30' });
    await saveProduction(env, { groupId: gid, date: '2026-12-01', quantity: '10000', productId: pid });
    await saveRow(env, 'stock_movements', { product_id: pid, movement_type: 'sale', quantity_milli: -4_000_000, movement_date: '2026-12-01' });
    await saveProduction(env, { groupId: gid, date: '2026-12-02', quantity: '12000', productId: pid });
    await saveRow(env, 'stock_movements', { product_id: pid, movement_type: 'sale', quantity_milli: -5_000_000, movement_date: '2026-12-02' });
    const rep = await buildOpsReport(db, 'inv_daily', R, '2026-12-25', { productId: pid });
    // Date | Opening | Produced | Purchased | Sold | Other | Closing
    expect(rep.rows).toEqual([
      ['2026-12-01', 20_000_000, 10_000_000, 0, 4_000_000, 0, 26_000_000],
      ['2026-12-02', 26_000_000, 12_000_000, 0, 5_000_000, 0, 33_000_000],
    ]);
    const closing = await buildOpsReport(db, 'inv_closing', { from: R.from, to: '2026-12-01' }, '2026-12-25');
    expect(closing.rows).toEqual([['Brick (Pcs)', 26_000_000]]);
    expect((await buildOpsReport(db, 'inv_production', R, '2026-12-25')).rows).toHaveLength(2);
  });

  it('low-stock report uses the configured level', async () => {
    const { db, env } = await setup();
    const p = await saveRow(env, 'products', { name: 'Brick', uom: 'Pcs', track_inventory: true });
    await addStockMovement(env, { productId: p.id as string, type: 'opening', quantity: '300', date: '2026-12-01' });
    expect((await buildOpsReport(db, 'inv_low', R, '2026-12-25', { lowStockMilli: 500_000 })).rows).toEqual([['Brick (Pcs)', 300_000, 'LOW']]);
    expect((await buildOpsReport(db, 'inv_low', R, '2026-12-25', { lowStockMilli: 0 })).rows).toEqual([]);
  });
});
