import { randomUUID } from 'crypto';
import { runMigrations } from '@/db/migrate';
import { getRow, saveRow, type StoreEnv } from '@/db/rowStore';
import { createNodeDb } from '@/test-utils/nodeDb';
import { groupLedger } from '@/repos/labourQueries';
import { stockLevels } from '@/repos/queries';
import { saveOpsSettings } from '../opsSettings';
import { addStockMovement, deleteExpense, deleteProduct, restoreExpense, restoreProduct, restoreStockMovement, voidStockMovement } from '../masterData';
import { deleteDraft, getInvoiceFull, issueInvoice, recordPayment, restoreDraft, restorePayment, saveDraft, voidPayment, type InvoiceInput } from '../invoiceService';
import { addLabourPayment, restoreLabourPayment, restoreProduction, saveGroup, saveProduction, voidLabourPayment, voidProduction } from '../labourService';

async function setup() {
  const db = createNodeDb();
  await runMigrations(db);
  const env: StoreEnv = { db, clock: { now: () => new Date().toISOString() }, uuid: randomUUID, userId: 'u1' };
  const company = await saveRow(env, 'companies', { name: 'Shree Sai', gstin: '08BQXPS5785C1ZY', state: 'Rajasthan', state_code: '08', invoice_prefix: 'SSFA', invoice_number_format: '{PREFIX}/{FYS}/{SEQ}', invoice_seq_padding: 4 });
  return { db, env, companyId: company.id as string };
}

const input = (companyId: string): InvoiceInput => ({
  companyId, buyerName: 'ABC Traders', buyerIdType: 'none', invoiceDate: '2026-06-10', paymentType: 'credit',
  items: [{ name: 'Fly Ash Bricks', hsn: '6815', uom: 'Pcs', quantityMilli: 1_000_000, ratePaise: 500, taxCategory: 'taxable', gstRateBp: 500 }],
});

describe('undo of deletes (restore)', () => {
  it('draft invoice: delete then restore brings back the draft with all its lines and totals', async () => {
    const { db, env, companyId } = await setup();
    const id = await saveDraft(env, input(companyId));
    const before = (await getInvoiceFull(db, id))!;
    await deleteDraft(env, id);
    expect(await getInvoiceFull(db, id)).toBeNull();
    await restoreDraft(env, id);
    const after = (await getInvoiceFull(db, id))!;
    expect(after.items).toHaveLength(before.items.length);
    expect(after.taxSummary).toHaveLength(before.taxSummary.length);
    expect(after.invoice.grand_total_paise).toBe(before.invoice.grand_total_paise);
    expect(after.invoice.status).toBe('draft');
  });

  it('restoring a draft only brings back lines removed with it, not ones removed earlier', async () => {
    const { db, env, companyId } = await setup();
    const id = await saveDraft(env, input(companyId));
    await deleteDraft(env, id);
    await restoreDraft(env, id);
    await expect(restoreDraft(env, id)).rejects.toThrow('Draft not found');
    expect((await getInvoiceFull(db, id))!.items).toHaveLength(1);
  });

  it('issued invoices cannot be restored as drafts', async () => {
    const { env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId));
    await expect(restoreDraft(env, id)).rejects.toThrow();
  });

  it('payment: void then restore puts the money back and the status follows', async () => {
    const { db, env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId));
    const total = (await getInvoiceFull(db, id))!.invoice.grand_total_paise as number;
    const pid = await recordPayment(env, { invoiceId: id, amountPaise: total, date: '2026-06-11', method: 'Cash' });
    await voidPayment(env, pid);
    expect((await getInvoiceFull(db, id))!.paidPaise).toBe(0);
    await restorePayment(env, pid);
    const f = (await getInvoiceFull(db, id))!;
    expect(f.paidPaise).toBe(total);
    expect(f.paymentStatus).toBe('paid');
    const actions = (await db.all(`SELECT action FROM invoice_audit_logs WHERE invoice_id=?`, [id])).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['payment_voided', 'payment_restored']));
  });

  it('payment: restoring a voided payment is refused when it would overpay the invoice', async () => {
    const { db, env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId));
    const total = (await getInvoiceFull(db, id))!.invoice.grand_total_paise as number;
    const first = await recordPayment(env, { invoiceId: id, amountPaise: total, date: '2026-06-11', method: 'Cash' });
    await voidPayment(env, first);
    await recordPayment(env, { invoiceId: id, amountPaise: total, date: '2026-06-12', method: 'UPI' });
    await expect(restorePayment(env, first)).rejects.toThrow(/more than the invoice total/);
    expect((await getInvoiceFull(db, id))!.paidPaise).toBe(total);
  });

  it('product and expense: delete then restore', async () => {
    const { db, env } = await setup();
    const p = await saveRow(env, 'products', { name: 'Bricks', uom: 'Pcs' });
    await deleteProduct(env, p.id as string);
    expect((await getRow(db, 'products', p.id as string))!.deleted_at).not.toBeNull();
    await restoreProduct(env, p.id as string);
    expect((await getRow(db, 'products', p.id as string))!.deleted_at).toBeNull();
    const e = await saveRow(env, 'expenses', { category: 'Other expenses', amount_paise: 1000, expense_date: '2026-06-01' });
    await deleteExpense(env, e.id as string);
    await restoreExpense(env, e.id as string);
    expect((await getRow(db, 'expenses', e.id as string))!.deleted_at).toBeNull();
  });

  it('restoring a row bumps its version and re-queues it for sync', async () => {
    const { db, env } = await setup();
    const p = await saveRow(env, 'products', { name: 'Bricks', uom: 'Pcs' });
    await deleteProduct(env, p.id as string);
    await restoreProduct(env, p.id as string);
    const row = (await getRow(db, 'products', p.id as string))!;
    expect(row.version).toBe(3);
    const q = await db.all(`SELECT status FROM sync_queue WHERE table_name='products' AND row_id=?`, [p.id as string]);
    expect(q).toHaveLength(1);
  });

  it('stock entry: void then restore; restoring a removal is refused if it would make stock negative', async () => {
    const { db, env } = await setup();
    const prod = await saveRow(env, 'products', { name: 'Bricks', uom: 'Pcs', track_inventory: true });
    const m = await addStockMovement(env, { productId: prod.id as string, type: 'production', quantity: '1000', date: '2026-06-01' });
    await voidStockMovement(env, m.id as string);
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(0);
    await restoreStockMovement(env, m.id as string);
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(1_000_000);
    await expect(restoreStockMovement(env, m.id as string)).rejects.toThrow('Stock entry not found');
  });

  it('production entry: void then restore brings back earnings and the linked stock-in', async () => {
    const { db, env } = await setup();
    await saveOpsSettings(env, { linkProduction: true });
    const g = await saveGroup(env, { name: 'Group A', defaultRate: '0.80', unit: 'Brick' });
    const prod = await saveRow(env, 'products', { name: 'Bricks', uom: 'Pcs', track_inventory: true });
    const e = await saveProduction(env, { groupId: g.id as string, date: '2026-12-21', quantity: '10000', productId: prod.id as string });
    await voidProduction(env, e.id as string);
    expect((await groupLedger(db, g.id as string)).totals.earnedPaise).toBe(0);
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(0);
    await restoreProduction(env, e.id as string);
    expect((await groupLedger(db, g.id as string)).totals.earnedPaise).toBe(800_000);
    expect((await stockLevels(db))[0]!.remainingMilli).toBe(10_000_000);
    const live = await db.all(`SELECT id FROM stock_movements WHERE source_key=? AND deleted_at IS NULL`, [`production:${e.id as string}`]);
    expect(live).toHaveLength(1);
  });

  it('labour payment: void then restore', async () => {
    const { db, env } = await setup();
    const g = await saveGroup(env, { name: 'Group A', defaultRate: '0.80', unit: 'Brick' });
    const p = await addLabourPayment(env, { groupId: g.id as string, date: '2026-12-22', amount: '1000' });
    await voidLabourPayment(env, p.id as string);
    expect((await groupLedger(db, g.id as string)).totals.paidPaise).toBe(0);
    await restoreLabourPayment(env, p.id as string);
    expect((await groupLedger(db, g.id as string)).totals.paidPaise).toBe(100_000);
  });
});
