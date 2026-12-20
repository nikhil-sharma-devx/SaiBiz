import { randomUUID } from 'crypto';
import { runMigrations } from '@/db/migrate';
import { getRow, saveRow, type StoreEnv } from '@/db/rowStore';
import { createNodeDb } from '@/test-utils/nodeDb';
import { FakeCloud } from '@/test-utils/fakeCloud';
import { SyncEngine } from '@/sync/engine';
import {
  cancelInvoice, deleteDraft, duplicateInvoice, getInvoiceFull, issueInvoice, recordPayment,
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

  it('continues the sequence across financial years unless a yearly restart is switched on', async () => {
    const { db, env, companyId } = await setup();
    await issueInvoice(env, input(companyId, { invoiceDate: '2026-03-31' }));
    const id = await issueInvoice(env, input(companyId, { invoiceDate: '2026-04-01' }));
    expect((await getInvoiceFull(db, id))!.invoice.invoice_number).toBe('SSFA/26-27/0002');

    await saveRow(env, 'companies', { id: companyId, invoice_fy_reset: true });
    const first = await issueInvoice(env, input(companyId, { invoiceDate: '2027-04-02' }));
    expect((await getInvoiceFull(db, first))!.invoice.invoice_number).toBe('SSFA/27-28/0001');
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

  it('locks issued invoices against editing', async () => {
    const { env, companyId } = await setup();
    const id = await issueInvoice(env, input(companyId));
    await expect(saveDraft(env, { ...input(companyId), id, buyerName: 'Hack' })).rejects.toThrow(/locked/);
    await expect(issueInvoice(env, { ...input(companyId), id })).rejects.toThrow(/locked/);
    await expect(deleteDraft(env, id)).rejects.toThrow(/Only drafts/);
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
