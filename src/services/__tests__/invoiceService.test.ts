import { randomUUID } from 'crypto';
import { runMigrations } from '@/db/migrate';
import { getRow, saveRow, type StoreEnv } from '@/db/rowStore';
import { createNodeDb } from '@/test-utils/nodeDb';
import { FakeCloud } from '@/test-utils/fakeCloud';
import { SyncEngine } from '@/sync/engine';
import { addStockMovement, voidStockMovement } from '../masterData';
import { saveOpsSettings } from '../opsSettings';
import { listStockMovements, stockLevels } from '@/repos/queries';
import {
  cancelInvoice, deleteCancelledInvoice, deleteDraft, duplicateInvoice, getInvoiceFull, issueInvoice, recordPayment,
  renumberUnsyncedInvoice, saveDraft, voidPayment, type InvoiceInput,
} from '../invoiceService';

async function setup(userId = 'u1') {
  const db = createNodeDb();
  await runMigrations(db);
  const clock = { now: () => new Date().toISOString() };
  const env: StoreEnv = { db, clock, uuid: randomUUID, userId };
  const company = await saveRow(env, 'companies', {
    name: 'Shree Sai Fly Ash Industries', gstin: '08BQXPS5785C1ZY', state: 'Rajasthan', state_code: '08',
    invoice_prefix: 'SSFA', invoice_number_format: '{PREFIX}/{FYS}/{SEQ}', invoice_seq_padding: 4,
    bank_name: 'Bank of India', bank_account_number: '66672110000022',
  });
  return { db, env, companyId: company.id as string };
}

const input = (companyId: string, over: Partial<InvoiceInput> = {}): InvoiceInput => ({
  companyId,
  buyerName: 'ABC Traders',
  buyerIdType: 'none',
  invoiceDate: '2026-06-10',
  paymentType: 'credit',
  items: [
    { name: 'Fly Ash Bricks', hsn: '6815', uom: 'Pcs', quantityMilli: 1_000_000, ratePaise: 500, taxCategory: 'taxable', gstRateBp: 500 },
    { name: 'CLC Blocks', hsn: '6810', uom: 'Pcs', quantityMilli: 200_000, ratePaise: 3500, taxCategory: 'taxable', gstRateBp: 1800 },
  ],
  ...over,
});

describe('invoice lifecycle', () => {
  it('issues an invoice with per-line GST, sequential numbers and a persisted tax summary', async () => {
    const { db, env, companyId } = await setup();
    const id1 = await issueInvoice(env, input(companyId));
    const id2 = await issueInvoice(env, input(companyId));
    const f1 = (await getInvoiceFull(db, id1))!;
    const f2 = (await getInvoiceFull(db, id2))!;
    expect(f1.invoice.invoice_number).toBe('SSFA/26-27/0001');
    expect(f2.invoice.invoice_number).toBe('SSFA/26-27/0002');
    expect(f1.invoice.taxable_paise).toBe(500000 + 700000);
    expect(f1.invoice.cgst_paise).toBe(12500 + 63000);
    expect(f1.invoice.grand_total_paise).toBe(1200000 + 151000);
    expect(f1.taxSummary.map((s) => s.gst_rate_bp)).toEqual([500, 1800]);
    expect(f1.items).toHaveLength(2);
    expect(f1.invoice.amount_in_words).toMatch(/^Rupees .* Only$/);
    const audit = await db.all(`SELECT action FROM invoice_audit_logs WHERE invoice_id=?`, [id1]);
    expect(audit.map((a) => a.action)).toContain('issued');
  });

  it('uses IGST when the buyer is in another state', async () => {
    const { db, env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId, { buyerStateCode: '09', buyerState: 'Uttar Pradesh' }));
    const f = (await getInvoiceFull(db, id))!;
    expect(f.invoice.supply_type).toBe('inter');
    expect(f.invoice.cgst_paise).toBe(0);
    expect(f.invoice.igst_paise).toBe(25000 + 126000);
  });

  it('restarts the sequence every financial year', async () => {
    const { db, env, companyId } = await setup();
    await issueInvoice(env, input(companyId, { invoiceDate: '2026-03-31' }));
    const id = await issueInvoice(env, input(companyId, { invoiceDate: '2026-04-01' }));
    expect((await getInvoiceFull(db, id))!.invoice.invoice_number).toBe('SSFA/26-27/0001');
    const next = await issueInvoice(env, input(companyId, { invoiceDate: '2026-04-02' }));
    expect((await getInvoiceFull(db, next))!.invoice.invoice_number).toBe('SSFA/26-27/0002');
  });

  it('drafts have no number, can be edited, and consume none', async () => {
    const { db, env, companyId } = await setup();
    const d = await saveDraft(env, input(companyId));
    expect((await getInvoiceFull(db, d))!.invoice.invoice_number).toBeNull();
    await saveDraft(env, { ...input(companyId), id: d, buyerName: 'Changed' });
    const issued = await issueInvoice(env, { ...input(companyId), id: d });
    expect((await getInvoiceFull(db, issued))!.invoice.invoice_number).toBe('SSFA/26-27/0001');
    expect(issued).toBe(d);
  });

  it('removes deleted draft rows from the invoice', async () => {
    const { db, env, companyId } = await setup();
    const d = await saveDraft(env, input(companyId));
    const items = (await getInvoiceFull(db, d))!.items;
    await saveDraft(env, { ...input(companyId), id: d, items: [{ ...input(companyId).items[0]!, id: items[0]!.id as string }] });
    expect((await getInvoiceFull(db, d))!.items).toHaveLength(1);
  });

  it('an issued invoice can be corrected in place: same number, new totals, audit entry', async () => {
    const { db, env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId));
    const before = (await getInvoiceFull(db, id))!.invoice;
    await issueInvoice(env, { ...input(companyId), id, buyerName: 'Corrected Name', items: [{ ...input(companyId).items[0]!, quantityMilli: 500_000 }] });
    const after = (await getInvoiceFull(db, id))!;
    expect(after.invoice.invoice_number).toBe(before.invoice_number);
    expect(after.invoice.status).toBe('issued');
    expect(after.invoice.buyer_name).toBe('Corrected Name');
    expect(Number(after.invoice.grand_total_paise)).toBeLessThan(Number(before.grand_total_paise));
    expect(after.items).toHaveLength(1);
    const log = await db.all(`SELECT action FROM invoice_audit_logs WHERE invoice_id=? ORDER BY created_at`, [id]);
    expect(log.map((r) => r.action)).toContain('revised');
  });

  it('cannot be turned back into a draft, moved to another financial year, or edited once cancelled; only drafts can be deleted', async () => {
    const { env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId));
    await expect(saveDraft(env, { ...input(companyId), id, buyerName: 'x' })).rejects.toThrow(/back to a draft/);
    await expect(issueInvoice(env, { ...input(companyId), id, invoiceDate: '2027-05-01' })).rejects.toThrow(/financial year/);
    await expect(deleteDraft(env, id)).rejects.toThrow(/Only drafts/);
    await cancelInvoice(env, id, 'wrong');
    await expect(issueInvoice(env, { ...input(companyId), id })).rejects.toThrow(/cancelled/);
  });

  it('correcting a bill after goods come back changes stock by the difference and keeps payments in check', async () => {
    const { db, env, companyId } = await setup();
    const p = await saveRow(env, 'products', { name: 'Fly Ash Bricks', uom: 'Pcs', track_inventory: true });
    await addStockMovement(env, { productId: p.id as string, type: 'opening', quantity: '5000', date: '2026-06-01' });
    const line = { productId: p.id as string, name: 'Fly Ash Bricks', uom: 'Pcs', quantityMilli: 1_000_000, ratePaise: 500, taxCategory: 'taxable' as const, gstRateBp: 500 };
    const id = await issueInvoice(env, input(companyId, { items: [line], syncInventory: true }));
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(4_000_000);
    const itemId = (await getInvoiceFull(db, id))!.items[0]!.id as string;
    await issueInvoice(env, input(companyId, { id, items: [{ ...line, id: itemId, quantityMilli: 800_000 }], syncInventory: true })); // 200 came back broken
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(4_200_000);
    const total = Number((await getInvoiceFull(db, id))!.invoice.grand_total_paise);
    await recordPayment(env, { invoiceId: id, date: '2026-06-11', amountPaise: total, method: 'Cash' });
    await expect(issueInvoice(env, input(companyId, { id, items: [{ ...line, id: itemId, quantityMilli: 100_000 }], syncInventory: true }))).rejects.toThrow(/Payments of/);
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(4_200_000);
  });

  it('keeps the original company snapshot when the profile changes later', async () => {
    const { db, env, companyId } = await setup();
    const id1 = await issueInvoice(env, input(companyId));
    await saveRow(env, 'companies', { id: companyId, gstin: '08ZZZZZ9999Z1Z5', bank_account_number: '999' });
    const id2 = await issueInvoice(env, input(companyId));
    const s1 = (await getInvoiceFull(db, id1))!.invoice.company_snapshot as Record<string, unknown>;
    const s2 = (await getInvoiceFull(db, id2))!.invoice.company_snapshot as Record<string, unknown>;
    expect(s1.gstin).toBe('08BQXPS5785C1ZY');
    expect(s1.bank_account_number).toBe('66672110000022');
    expect(s2.gstin).toBe('08ZZZZZ9999Z1Z5');
  });

  it('duplicates as a new draft without copying the number', async () => {
    const { db, env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId));
    const copy = await duplicateInvoice(env, id, '2026-06-20');
    const f = (await getInvoiceFull(db, copy))!;
    expect(f.invoice.status).toBe('draft');
    expect(f.invoice.invoice_number).toBeNull();
    expect(f.invoice.duplicated_from_id).toBe(id);
    expect(f.items).toHaveLength(2);
    expect(f.invoice.grand_total_paise).toBe((await getInvoiceFull(db, id))!.invoice.grand_total_paise);
  });

  it('cancels with a reason, keeps the number, and blocks payments afterwards', async () => {
    const { db, env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId));
    await expect(cancelInvoice(env, id, ' ')).rejects.toThrow(/reason/);
    await cancelInvoice(env, id, 'Wrong buyer');
    const f = (await getInvoiceFull(db, id))!;
    expect(f.invoice).toMatchObject({ status: 'cancelled', invoice_number: 'SSFA/26-27/0001', cancel_reason: 'Wrong buyer' });
    await expect(recordPayment(env, { invoiceId: id, amountPaise: 100, date: '2026-06-11', method: 'Cash' })).rejects.toThrow(/issued/);
    // the next invoice does not reuse the cancelled number
    const next = await issueInvoice(env, input(companyId));
    expect((await getInvoiceFull(db, next))!.invoice.invoice_number).toBe('SSFA/26-27/0002');
  });
});

describe('payments', () => {
  it('tracks partial payments separately and never changes invoice totals', async () => {
    const { db, env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId, { dueDate: '2099-01-01' }));
    const total = (await getInvoiceFull(db, id))!.invoice.grand_total_paise as number;
    await recordPayment(env, { invoiceId: id, amountPaise: 50000, date: '2026-06-11', method: 'UPI', reference: 'UTR1' });
    let f = (await getInvoiceFull(db, id))!;
    expect(f.paymentStatus).toBe('partial');
    expect(f.outstandingPaise).toBe(total - 50000);
    expect(f.invoice.grand_total_paise).toBe(total);

    await expect(recordPayment(env, { invoiceId: id, amountPaise: total, date: '2026-06-12', method: 'Cash' })).rejects.toThrow(/exceeds/);
    const p2 = await recordPayment(env, { invoiceId: id, amountPaise: total - 50000, date: '2026-06-12', method: 'Cash' });
    f = (await getInvoiceFull(db, id))!;
    expect(f.paymentStatus).toBe('paid');
    expect(f.payments).toHaveLength(2);

    await voidPayment(env, p2);
    f = (await getInvoiceFull(db, id))!;
    expect(f.paymentStatus).toBe('partial');
    expect(f.payments).toHaveLength(1);
    const actions = (await db.all(`SELECT action FROM invoice_audit_logs WHERE invoice_id=?`, [id])).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['payment_recorded', 'payment_voided']));
  });

  it('flags overdue credit invoices', async () => {
    const { db, env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId, { dueDate: '2026-01-01' }));
    expect((await getInvoiceFull(db, id, '2026-06-01'))!.paymentStatus).toBe('overdue');
  });
});


describe('draft synced, then edited and issued offline', () => {
  it('uploads child edits before the parent becomes issued (no immutability conflict)', async () => {
    const cloud = new FakeCloud('u1');
    const d = await setup();
    const engine = new SyncEngine({ env: d.env, remote: cloud.asUser('u1') });
    const draftId = await saveDraft(d.env, input(d.companyId));
    await engine.run();
    expect(cloud.tables.get('invoices')!.get(draftId)!.status).toBe('draft');

    // offline: change an item (replaces the line set) and issue
    const items = (await getInvoiceFull(d.db, draftId))!.items;
    const edited = { ...input(d.companyId), id: draftId, items: [{ ...input(d.companyId).items[0]!, id: items[0]!.id as string, quantityMilli: 2_000_000 }] };
    await issueInvoice(d.env, edited);
    const r = await engine.run();

    expect(r.conflicts).toBe(0);
    expect(r.failed).toBe(0);
    expect(cloud.tables.get('invoices')!.get(draftId)!.status).toBe('issued');
    expect((await d.db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM sync_queue`))!.n).toBe(0);
  });
});

describe('two-device number collision', () => {
  it('renumbers an unsynced duplicate only on explicit request, with audit', async () => {
    const cloud = new FakeCloud('u1');
    const d1 = await setup();
    const e1 = new SyncEngine({ env: d1.env, remote: cloud.asUser('u1') });
    await e1.run(); // company reaches the cloud

    // second device signs in as the same user and restores
    const db2 = createNodeDb();
    await runMigrations(db2);
    const env2: StoreEnv = { db: db2, clock: d1.env.clock, uuid: randomUUID, userId: 'u1' };
    const e2 = new SyncEngine({ env: env2, remote: cloud.asUser('u1') });
    await e2.run();
    expect(await getRow(db2, 'companies', d1.companyId)).not.toBeNull();

    // both devices issue "0001" while offline from each other
    await issueInvoice(d1.env, input(d1.companyId));
    const mine = await issueInvoice(env2, input(d1.companyId, { buyerName: 'Second device buyer' }));
    await e1.run();
    const r = await e2.run();
    expect(r.conflicts).toBe(1);
    expect((await getRow(db2, 'invoices', mine))!.invoice_number).toBe('SSFA/26-27/0001'); // not silently changed

    const num = await renumberUnsyncedInvoice(env2, mine);
    expect(num).toBe('SSFA/26-27/0002'); // 0001 (other device's) was pulled, so next is 0002
    const r2 = await e2.run();
    expect(r2.conflicts).toBe(0);
    expect(cloud.tables.get('invoices')!.size).toBe(2);
    const actions = (await db2.all(`SELECT action FROM invoice_audit_logs WHERE invoice_id=?`, [mine])).map((a) => a.action);
    expect(actions).toContain('renumbered');
  });

  it('refuses to renumber an invoice that already exists in the cloud', async () => {
    const cloud = new FakeCloud('u1');
    const d = await setup();
    const e = new SyncEngine({ env: d.env, remote: cloud.asUser('u1') });
    const id = await issueInvoice(d.env, input(d.companyId));
    await e.run();
    await expect(renumberUnsyncedInvoice(d.env, id)).rejects.toThrow(/already exists in the cloud/);
  });
});

describe('GST type override and manual CGST/SGST', () => {
  const taxableLine = (over = {}) => ({ name: 'Bricks', uom: 'Pcs', quantityMilli: 1_000_000, ratePaise: 1000, taxCategory: 'taxable' as const, gstRateBp: 1800, ...over });

  it('forces IGST for a same-state buyer when the user chooses IGST', async () => {
    const { db, env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId, { buyerStateCode: '08', supplyMode: 'inter', items: [taxableLine()] }));
    const inv = (await getInvoiceFull(db, id))!.invoice;
    expect(inv.supply_type).toBe('inter');
    expect(inv.supply_mode).toBe('inter');
    expect(inv.igst_paise).toBe(180_000);
    expect(inv.cgst_paise).toBe(0);
    expect(inv.sgst_paise).toBe(0);
  });

  it('forces CGST + SGST for an other-state buyer when the user chooses it', async () => {
    const { db, env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId, { buyerStateCode: '27', supplyMode: 'intra', items: [taxableLine()] }));
    const inv = (await getInvoiceFull(db, id))!.invoice;
    expect(inv.supply_type).toBe('intra');
    expect(inv.igst_paise).toBe(0);
    expect(inv.cgst_paise).toBe(90_000);
  });

  it('keeps auto mode deciding by state', async () => {
    const { db, env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId, { buyerStateCode: '27', items: [taxableLine()] }));
    expect((await getInvoiceFull(db, id))!.invoice.supply_type).toBe('inter');
  });

  it('applies unequal CGST / SGST rates and stores the combined rate', async () => {
    const { db, env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId, { items: [taxableLine({ cgstBp: 600, sgstBp: 300 })] }));
    const full = (await getInvoiceFull(db, id))!;
    expect(full.invoice.cgst_paise).toBe(60_000);
    expect(full.invoice.sgst_paise).toBe(30_000);
    expect(full.items[0]).toMatchObject({ cgst_bp: 600, sgst_bp: 300, gst_rate_bp: 900 });
  });

  it('lets one manual head take the remainder of the GST rate', async () => {
    const { db, env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId, { items: [taxableLine({ cgstBp: 1000 })] }));
    expect((await getInvoiceFull(db, id))!.items[0]).toMatchObject({ cgst_bp: 1000, sgst_bp: 800 });
  });

  it('ignores manual CGST / SGST rates on an IGST supply', async () => {
    const { db, env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId, { supplyMode: 'inter', items: [taxableLine({ cgstBp: 600, sgstBp: 300 })] }));
    expect((await getInvoiceFull(db, id))!.invoice).toMatchObject({ igst_paise: 180_000, cgst_paise: 0, sgst_paise: 0 });
  });

  it('keeps the override and the manual split when duplicating', async () => {
    const { db, env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId, { items: [taxableLine({ cgstBp: 600, sgstBp: 300 })] }));
    const copy = await duplicateInvoice(env, id, '2026-06-20');
    const full = (await getInvoiceFull(db, copy))!;
    expect(full.items[0]).toMatchObject({ cgst_bp: 600, sgst_bp: 300 });
  });
});

describe('deleting and cancelling', () => {
  it('cancelInvoice reports success so the UI can close its prompt', async () => {
    const { env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId));
    await expect(cancelInvoice(env, id, 'Wrong buyer')).resolves.toBe(true);
  });

  it('deletes a cancelled invoice but refuses an issued one', async () => {
    const { db, env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId));
    await expect(deleteCancelledInvoice(env, id)).rejects.toThrow('Cancel the invoice first');
    await cancelInvoice(env, id, 'Wrong buyer');
    await expect(deleteCancelledInvoice(env, id)).resolves.toBe(true);
    expect(await getInvoiceFull(db, id)).toBeNull();
  });

  it('deleting a draft removes it from the books', async () => {
    const { db, env, companyId } = await setup();
    const id = await saveDraft(env, input(companyId));
    await deleteDraft(env, id);
    expect(await getInvoiceFull(db, id)).toBeNull();
  });
});

describe('inventory deducts on issue', () => {
  it('takes issued quantities out of stock for tracked products, and gives them back on cancel', async () => {
    const { db, env, companyId } = await setup();
    const prod = await saveRow(env, 'products', { name: 'Fly Ash Bricks', uom: 'Pcs', track_inventory: true });
    await addStockMovement(env, { productId: prod.id as string, type: 'production', quantity: '5000', date: '2026-06-09' });
    const id = await issueInvoice(env, input(companyId, { items: [
      { productId: prod.id as string, name: 'Fly Ash Bricks', uom: 'Pcs', quantityMilli: 1_200_000, ratePaise: 500, taxCategory: 'taxable', gstRateBp: 500 },
    ] }));
    expect((await stockLevels(db))[0]).toMatchObject({ producedMilli: 5_000_000, soldMilli: 1_200_000, remainingMilli: 3_800_000 });
    await cancelInvoice(env, id, 'Wrong buyer');
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(5_000_000);
  });

  it('adding production turns tracking on, lists day by day, and can be removed', async () => {
    const { db, env } = await setup();
    const prod = await saveRow(env, 'products', { name: 'Bricks', uom: 'Pcs', track_inventory: false });
    const m1 = await addStockMovement(env, { productId: prod.id as string, type: 'production', quantity: '1000', date: '2026-06-01' });
    await addStockMovement(env, { productId: prod.id as string, type: 'production', quantity: '2500', date: '2026-06-02' });
    expect((await getRow(db, 'products', prod.id as string))!.track_inventory).toBe(true);
    const log = await listStockMovements(db);
    expect(log.map((m) => m.movement_date)).toEqual(['2026-06-02', '2026-06-01']);
    await voidStockMovement(env, m1.id as string);
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(2_500_000);
  });

  it('refuses to remove a sale movement directly', async () => {
    const { db, env, companyId } = await setup();
    const prod = await saveRow(env, 'products', { name: 'Bricks', uom: 'Pcs', track_inventory: true });
    await addStockMovement(env, { productId: prod.id as string, type: 'opening', quantity: '10', date: '2026-06-01' });
    await issueInvoice(env, input(companyId, { items: [{ productId: prod.id as string, name: 'Bricks', uom: 'Pcs', quantityMilli: 1000, ratePaise: 500, taxCategory: 'taxable', gstRateBp: 500 }] }));
    const sale = (await listStockMovements(db)).find((m) => m.movement_type === 'sale')!;
    await expect(voidStockMovement(env, sale.id)).rejects.toThrow('Cancel or edit that document');
  });
});

describe('link billing with inventory', () => {
  const tracked = (env: StoreEnv) => saveRow(env, 'products', { name: 'Fly Ash Bricks', uom: 'Pcs', track_inventory: true });
  const line = (productId: string, qtyMilli: number) => ({ productId, name: 'Fly Ash Bricks', uom: 'Pcs', quantityMilli: qtyMilli, ratePaise: 500, taxCategory: 'taxable' as const, gstRateBp: 500 });

  it('is not deducted when the link is off, and cancelling then changes nothing', async () => {
    const { db, env, companyId } = await setup();
    await saveOpsSettings(env, { linkBilling: false });
    const p = await tracked(env);
    await addStockMovement(env, { productId: p.id as string, type: 'opening', quantity: '5000', date: '2026-06-01' });
    const id = await issueInvoice(env, input(companyId, { items: [line(p.id as string, 1_000_000)] }));
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(5_000_000);
    await cancelInvoice(env, id, 'x');
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(5_000_000);
  });

  it('blocks an invoice larger than stock with a clear message, and allows it when negative stock is allowed', async () => {
    const { db, env, companyId } = await setup();
    const p = await tracked(env);
    await addStockMovement(env, { productId: p.id as string, type: 'opening', quantity: '500', date: '2026-06-01' });
    await expect(issueInvoice(env, input(companyId, { items: [line(p.id as string, 1_000_000)] }))).rejects.toThrow('Not enough stock of Fly Ash Bricks');
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(500_000); // nothing half-saved
    await saveOpsSettings(env, { allowNegativeStock: true });
    await issueInvoice(env, input(companyId, { items: [line(p.id as string, 1_000_000)] }));
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(-500_000);
  });

  it('adds the same product across lines before checking stock', async () => {
    const { env, companyId } = await setup();
    const p = await tracked(env);
    await addStockMovement(env, { productId: p.id as string, type: 'opening', quantity: '1500', date: '2026-06-01' });
    await expect(issueInvoice(env, input(companyId, { items: [line(p.id as string, 1_000_000), line(p.id as string, 1_000_000)] }))).rejects.toThrow('Not enough stock');
  });

  it('skips products that do not track stock, and posts a reversal (not a delete) on cancel', async () => {
    const { db, env, companyId } = await setup();
    const service = await saveRow(env, 'products', { name: 'Transport', uom: 'Trip', track_inventory: false });
    const p = await tracked(env);
    await addStockMovement(env, { productId: p.id as string, type: 'opening', quantity: '5000', date: '2026-06-01' });
    const id = await issueInvoice(env, input(companyId, { items: [line(p.id as string, 1_000_000), { ...line(service.id as string, 1000), name: 'Transport' }] }));
    expect((await stockLevels(db))).toHaveLength(1);
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(4_000_000);
    await cancelInvoice(env, id, 'Wrong buyer');
    const moves = await db.all<{ movement_type: string }>(`SELECT movement_type FROM stock_movements WHERE invoice_id=? AND deleted_at IS NULL ORDER BY movement_type`, [id]);
    expect(moves.map((m) => m.movement_type)).toEqual(['sale', 'sale_reversal']);
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(5_000_000);
  });

  it('never posts a second deduction for the same invoice line', async () => {
    const { db, env, companyId } = await setup();
    const p = await tracked(env);
    await addStockMovement(env, { productId: p.id as string, type: 'opening', quantity: '5000', date: '2026-06-01' });
    const id = await issueInvoice(env, input(companyId, { items: [line(p.id as string, 1_000_000)] }));
    const move = (await db.first<{ source_key: string }>(`SELECT source_key FROM stock_movements WHERE invoice_id=?`, [id]))!;
    expect(move.source_key).toMatch(/^invoice:/);
    await expect(db.run(`INSERT INTO stock_movements (id,user_id,created_at,updated_at,product_id,movement_type,quantity_milli,movement_date,source_key) VALUES ('dup','u1','t','t','${p.id as string}','sale',-1,'2026-06-10','${move.source_key}')`)).rejects.toThrow();
  });
});

describe('per-invoice "sync with inventory" switch', () => {
  const setupStock = async () => {
    const s = await setup();
    const p = await saveRow(s.env, 'products', { name: 'Fly Ash Bricks', uom: 'Pcs', track_inventory: true });
    await addStockMovement(s.env, { productId: p.id as string, type: 'opening', quantity: '5000', date: '2026-06-01' });
    const items = [{ productId: p.id as string, name: 'Fly Ash Bricks', uom: 'Pcs', quantityMilli: 1_000_000, ratePaise: 500, taxCategory: 'taxable' as const, gstRateBp: 500 }];
    return { ...s, items };
  };

  it('switch off: the bill is issued and stock is untouched, even when the default is to sync', async () => {
    const { db, env, companyId, items } = await setupStock();
    const id = await issueInvoice(env, input(companyId, { items, syncInventory: false }));
    expect((await getInvoiceFull(db, id))!.invoice.status).toBe('issued');
    expect((await getInvoiceFull(db, id))!.invoice.inventory_sync).toBe(false);
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(5_000_000);
  });

  it('switch off also skips the stock check, so a bill larger than stock is still issued', async () => {
    const { db, env, companyId, items } = await setupStock();
    await issueInvoice(env, input(companyId, { items: [{ ...items[0]!, quantityMilli: 9_000_000 }], syncInventory: false }));
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(5_000_000);
  });

  it('switch on deducts even when the global default is off', async () => {
    const { db, env, companyId, items } = await setupStock();
    await saveOpsSettings(env, { linkBilling: false });
    await issueInvoice(env, input(companyId, { items, syncInventory: true }));
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(4_000_000);
  });

  it('the choice is saved with the draft and used when it is issued later; cancelling a non-synced bill changes nothing', async () => {
    const { db, env, companyId, items } = await setupStock();
    const draft = await saveDraft(env, input(companyId, { items, syncInventory: false }));
    expect((await getInvoiceFull(db, draft))!.invoice.inventory_sync).toBe(false);
    await issueInvoice(env, input(companyId, { id: draft, items, syncInventory: false }));
    await cancelInvoice(env, draft, 'x');
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(5_000_000);
  });

  it('leaving it unset follows the global default', async () => {
    const { db, env, companyId, items } = await setupStock();
    await issueInvoice(env, input(companyId, { items }));
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(4_000_000);
  });
});
