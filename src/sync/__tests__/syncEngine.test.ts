import { randomUUID } from 'crypto';
import { runMigrations } from '@/db/migrate';
import { getRow, saveRow, type StoreEnv } from '@/db/rowStore';
import { createNodeDb } from '@/test-utils/nodeDb';
import { FakeCloud } from '@/test-utils/fakeCloud';
import { SyncEngine, backoffMs, getSyncStatus } from '../engine';

const A = 'user-a';
const B = 'user-b';

class TestClock {
  t = Date.UTC(2026, 5, 1);
  now() { return new Date(this.t).toISOString(); }
  advance(ms: number) { this.t += ms; }
}

async function device(userId: string, cloud: FakeCloud) {
  const db = createNodeDb();
  await runMigrations(db);
  const clock = new TestClock();
  const env: StoreEnv = { db, clock, uuid: () => randomUUID(), userId };
  const engine = new SyncEngine({ env, remote: cloud.asUser(userId) });
  return { db, clock, env, engine };
}

const company = (env: StoreEnv) => saveRow(env, 'companies', { name: 'Shree Sai Fly Ash Industries' });
const invoice = (env: StoreEnv, companyId: string, over: Record<string, unknown> = {}) =>
  saveRow(env, 'invoices', {
    company_id: companyId, fiscal_year: '2026-27', status: 'issued', invoice_number: 'SSFA/26-27/0001',
    invoice_seq: 1, invoice_date: '2026-06-01', buyer_name: 'ABC Traders', company_snapshot: { name: 'x' },
    grand_total_paise: 100000, ...over,
  });

describe('offline-first sync', () => {
  it('saves locally as pending, then syncs only after server confirmation', async () => {
    const cloud = new FakeCloud(A);
    const d = await device(A, cloud);
    const c = await company(d.env);
    await invoice(d.env, c.id as string);

    expect((await getSyncStatus(d.db)).pending).toBe(2);
    expect((await getRow(d.db, 'invoices', (await d.db.first<{ id: string }>('SELECT id FROM invoices'))!.id))!.version).toBe(1);

    cloud.online = false;
    const offline = await d.engine.run();
    expect(offline.pushed).toBe(0);
    const row = await d.db.first<{ sync_status: string }>('SELECT sync_status FROM invoices');
    expect(row!.sync_status).not.toBe('synced'); // never 'synced' without confirmation
    expect((await d.db.first<{ sync_status: string }>('SELECT sync_status FROM companies'))!.sync_status).toBe('failed');

    cloud.online = true;
    d.clock.advance(backoffMs(1) + 1);
    const ok = await d.engine.run();
    expect(ok.pushed).toBe(2);
    expect((await d.db.first<{ sync_status: string }>('SELECT sync_status FROM invoices'))!.sync_status).toBe('synced');
    expect((await getSyncStatus(d.db)).pending).toBe(0);
    expect(cloud.tables.get('invoices')!.size).toBe(1);
  });

  it('pushes parents before children and uses exponential backoff', async () => {
    const cloud = new FakeCloud(A);
    const d = await device(A, cloud);
    const c = await company(d.env);
    await invoice(d.env, c.id as string);
    await d.engine.run();
    expect(cloud.pushLog[0]!.startsWith('companies:')).toBe(true);

    expect(backoffMs(1)).toBe(5000);
    expect(backoffMs(2)).toBe(10000);
    expect(backoffMs(3)).toBe(20000);
    expect(backoffMs(30)).toBe(3600000);
  });

  it('does not retry before the backoff window elapses', async () => {
    const cloud = new FakeCloud(A);
    const d = await device(A, cloud);
    await company(d.env);
    cloud.online = false;
    await d.engine.run();
    cloud.online = true;
    expect((await d.engine.run()).pushed).toBe(0); // still backing off
    d.clock.advance(6000);
    expect((await d.engine.run()).pushed).toBe(1);
  });

  it('is idempotent when the server applied the write but the response was lost', async () => {
    const cloud = new FakeCloud(A);
    const d = await device(A, cloud);
    await company(d.env);
    cloud.dropNextResponse = true;
    await d.engine.run();
    expect(cloud.tables.get('companies')!.size).toBe(1);
    d.clock.advance(10_000);
    const r = await d.engine.run();
    expect(r.conflicts).toBe(0);
    expect(cloud.tables.get('companies')!.size).toBe(1); // no duplicate
    expect((await d.db.first<{ sync_status: string }>('SELECT sync_status FROM companies'))!.sync_status).toBe('synced');
  });

  it('coalesces repeated offline edits into one upload of the latest data', async () => {
    const cloud = new FakeCloud(A);
    const d = await device(A, cloud);
    const c = await saveRow(d.env, 'customers', { name: 'Raj', id_type: 'none' });
    await saveRow(d.env, 'customers', { id: c.id, name: 'Raj Kumar' });
    await saveRow(d.env, 'customers', { id: c.id, phone: '9999999999' });
    expect((await getSyncStatus(d.db)).pending).toBe(1);
    await d.engine.run();
    const stored = cloud.tables.get('customers')!.get(c.id as string)!;
    expect(stored).toMatchObject({ name: 'Raj Kumar', phone: '9999999999' });
  });

  it('restores data on a second device without duplicates', async () => {
    const cloud = new FakeCloud(A);
    const d1 = await device(A, cloud);
    const c = await company(d1.env);
    await invoice(d1.env, c.id as string);
    await d1.engine.run();

    const d2 = await device(A, cloud);
    const r = await d2.engine.run();
    expect(r.pulled).toBeGreaterThanOrEqual(2);
    await d2.engine.run(); // second run is a no-op
    expect((await d2.db.all('SELECT * FROM invoices')).length).toBe(1);
    expect((await getSyncStatus(d2.db)).pending).toBe(0);
  });

  it('detects divergent edits and never silently overwrites; keep_server resolves', async () => {
    const cloud = new FakeCloud(A);
    const d1 = await device(A, cloud);
    const cust = await saveRow(d1.env, 'customers', { name: 'Old Name', id_type: 'none' });
    await d1.engine.run();

    cloud.serverEdit('customers', cust.id as string, { name: 'Edited On Phone 2' });
    await saveRow(d1.env, 'customers', { id: cust.id, name: 'Edited On Phone 1' });
    const r = await d1.engine.run();
    expect(r.conflicts).toBe(1);
    expect(cloud.tables.get('customers')!.get(cust.id as string)!.name).toBe('Edited On Phone 2');
    expect((await getRow(d1.db, 'customers', cust.id as string))!.name).toBe('Edited On Phone 1'); // local kept for the user

    const conflict = (await d1.db.first<{ id: string }>('SELECT id FROM sync_conflicts WHERE resolved_at IS NULL'))!;
    await d1.engine.resolveConflict(conflict.id, 'keep_server');
    expect((await getRow(d1.db, 'customers', cust.id as string))!.name).toBe('Edited On Phone 2');
    expect((await getSyncStatus(d1.db)).conflicts).toBe(0);
  });

  it('keep_local re-uploads on top of the server version', async () => {
    const cloud = new FakeCloud(A);
    const d = await device(A, cloud);
    const cust = await saveRow(d.env, 'customers', { name: 'Old', id_type: 'none' });
    await d.engine.run();
    cloud.serverEdit('customers', cust.id as string, { name: 'Server' });
    await saveRow(d.env, 'customers', { id: cust.id, name: 'Mine' });
    await d.engine.run();
    const conflict = (await d.db.first<{ id: string }>('SELECT id FROM sync_conflicts WHERE resolved_at IS NULL'))!;
    await d.engine.resolveConflict(conflict.id, 'keep_local');
    await d.engine.run();
    expect(cloud.tables.get('customers')!.get(cust.id as string)!.name).toBe('Mine');
  });

  it('flags duplicate invoice numbers issued offline on two devices as a conflict', async () => {
    const cloud = new FakeCloud(A);
    const d1 = await device(A, cloud);
    const d2 = await device(A, cloud);
    const c1 = await company(d1.env);
    await d1.engine.run();
    await d2.engine.run(); // d2 gets the company, then both go offline
    await invoice(d1.env, c1.id as string);
    const inv2 = await invoice(d2.env, c1.id as string, { buyer_name: 'Different Buyer' });
    await d1.engine.run();
    const r = await d2.engine.run(); // push is rejected, then pull brings d1's invoice in
    expect(r.conflicts).toBe(1);
    expect(cloud.tables.get('invoices')!.size).toBe(1); // second was NOT silently stored
    expect((await d2.db.all('SELECT * FROM invoices')).length).toBe(2); // both visible locally
    expect((await getRow(d2.db, 'invoices', inv2.id as string))!.invoice_number).toBe('SSFA/26-27/0001'); // not silently renumbered
    const q = await d2.db.first<{ last_error: string }>(`SELECT last_error FROM sync_queue WHERE status='conflict'`);
    expect(q!.last_error).toBe('duplicate_invoice_number');
  });

  it('refuses to overwrite an issued invoice with keep_local', async () => {
    const cloud = new FakeCloud(A);
    const d1 = await device(A, cloud);
    const c = await company(d1.env);
    const inv = await invoice(d1.env, c.id as string);
    await d1.engine.run();
    cloud.serverEdit('invoices', inv.id as string, { notes: 'edited elsewhere' });
    await saveRow(d1.env, 'invoices', { id: inv.id, notes: 'local note' });
    await d1.engine.run();
    const conflict = (await d1.db.first<{ id: string }>('SELECT id FROM sync_conflicts WHERE resolved_at IS NULL'))!;
    await expect(d1.engine.resolveConflict(conflict.id, 'keep_local')).rejects.toThrow(/Issued invoices/);
  });
});

describe('account isolation', () => {
  it("user B never receives user A's records", async () => {
    const cloud = new FakeCloud(A);
    const da = await device(A, cloud);
    await saveRow(da.env, 'customers', { name: 'A-only customer', id_type: 'none' });
    await da.engine.run();

    const db = await device(B, cloud);
    await db.engine.run();
    expect((await db.db.all('SELECT * FROM customers')).length).toBe(0);
  });

  it('ignores rows with a foreign user_id even if the server returned them', async () => {
    const cloud = new FakeCloud(A);
    const da = await device(A, cloud);
    await saveRow(da.env, 'customers', { name: 'A', id_type: 'none' });
    await da.engine.run();
    // Misconfigured server leaks A's rows to B's pull:
    const leaky = { ...cloud.asUser(A), pullSince: cloud.asUser(A).pullSince };
    const db = await device(B, cloud);
    const e = new SyncEngine({ env: db.env, remote: leaky });
    await e.pull();
    expect((await db.db.all('SELECT * FROM customers')).length).toBe(0);
  });

  it('cannot modify a row owned by another account', async () => {
    const cloud = new FakeCloud(A);
    const da = await device(A, cloud);
    const c = await saveRow(da.env, 'customers', { name: 'A', id_type: 'none' });
    // Same physical DB, different logged-in user (what a missing per-user DB split would allow):
    const hijack: StoreEnv = { ...da.env, userId: B };
    await expect(saveRow(hijack, 'customers', { id: c.id, name: 'hacked' })).rejects.toThrow(/another account/);
  });
});

describe('sync resilience', () => {
  it('skips a pulled row that clashes with local data instead of stopping the whole pull', async () => {
    const cloud = new FakeCloud(A);
    const a = await device(A, cloud);
    const c = await company(a.env);
    await invoice(a.env, c.id as string);
    await saveRow(a.env, 'app_settings', { key: 'notify', value: { enabled: true } });
    await a.engine.run();

    // The second phone made its own 'notify' setting before it ever synced, so the cloud copy clashes on the unique key.
    const b = await device(A, cloud);
    await saveRow(b.env, 'app_settings', { key: 'notify', value: { enabled: false } });
    await expect(b.engine.pull()).resolves.toBeGreaterThan(0);
    expect(await b.db.first('SELECT id FROM invoices')).toBeTruthy();
    const errs = await b.db.all<{ message: string }>('SELECT message FROM sync_errors');
    expect(errs.some((e) => /pull skipped a row/.test(e.message))).toBe(true);
  });
  it('lets a refused record with no cloud copy be discarded so it stops blocking', async () => {
    const cloud = new FakeCloud(A);
    const d = await device(A, cloud);
    const row = await saveRow(d.env, 'customers', { name: 'Refused Customer' });
    await d.db.run(`INSERT INTO sync_conflicts (id, table_name, row_id, local_json, server_json, reason, created_at) VALUES ('c1','customers',?,?,NULL,'rejected',?)`, [row.id as string, JSON.stringify(row), d.clock.now()]);
    await d.db.run(`UPDATE sync_queue SET status='conflict' WHERE row_id=?`, [row.id as string]);
    await d.engine.resolveConflict('c1', 'discard_local');
    expect((await d.db.first<{ deleted_at: string | null }>('SELECT deleted_at FROM customers WHERE id=?', [row.id as string]))!.deleted_at).toBeTruthy();
    expect(await d.db.first('SELECT id FROM sync_queue WHERE row_id=?', [row.id as string])).toBeNull();
    expect(await d.db.first('SELECT id FROM sync_conflicts WHERE resolved_at IS NULL')).toBeNull();
  });

  it('re-sends a product the cloud lost, so a stock entry that points at it is accepted', async () => {
    const cloud = new FakeCloud(A);
    const d = await device(A, cloud);
    const product = await saveRow(d.env, 'products', { name: 'Fly Ash Bricks', uom: 'Pcs' });
    await d.engine.run();
    // The cloud is cleared while the phone still remembers the product as uploaded.
    cloud.t('products').clear();
    await saveRow(d.env, 'stock_movements', { product_id: product.id, movement_type: 'opening', quantity_milli: 1000, movement_date: '2026-06-01' });
    await d.engine.run();
    d.clock.advance(60 * 60 * 1000);
    const r = await d.engine.run();
    expect(cloud.t('products').has(product.id as string)).toBe(true);
    expect(cloud.t('stock_movements').size).toBe(1);
    expect(r.failed).toBe(0);
  });
});
