import { randomUUID } from 'crypto';
import { MIGRATIONS } from '@/db/migrations';
import { runMigrations } from '@/db/migrate';
import { saveRow, type StoreEnv } from '@/db/rowStore';
import { createNodeDb } from '@/test-utils/nodeDb';
import { cancelInvoice, deleteCancelledInvoice, getInvoiceFull, issueInvoice, type InvoiceInput } from '../invoiceService';
import { getNumberingState } from '../numbering';

/** A phone that already holds data written by the previous version of the app, then upgrades. */
async function upgradedPhone() {
  const db = createNodeDb();
  for (const m of MIGRATIONS.filter((x) => x.version <= 8)) { await db.exec(m.sql); await db.exec(`PRAGMA user_version = ${m.version}`); }
  const env: StoreEnv = { db, clock: { now: () => new Date().toISOString() }, uuid: randomUUID, userId: 'u1' };
  // The old version: one running sequence across years, prefix and year in the number, no yearly restart.
  const co = await saveRow(env, 'companies', { name: 'Shree Sai', state_code: '08', invoice_prefix: 'SSFA', invoice_number_format: '{PREFIX}/{FYS}/{SEQ}', invoice_seq_padding: 4, invoice_fy_reset: false });
  const legacy = async (n: number, fy: string, date: string, status = 'issued') => saveRow(env, 'invoices', {
    company_id: co.id, status, invoice_number: `SSFA/${fy.slice(2)}/${String(n).padStart(4, '0')}`, invoice_seq: n, fiscal_year: fy, series: '', invoice_date: date,
    buyer_name: 'Old Customer', company_snapshot: { name: 'Shree Sai' }, grand_total_paise: 100000, taxable_paise: 100000, supply_type: 'intra',
  });
  const a = await legacy(1, '2025-26', '2026-02-01');
  const b = await legacy(2, '2025-26', '2026-03-10');
  const c = await legacy(3, '2026-27', '2026-05-05'); // numbering never restarted in the old version
  await runMigrations(db);
  return { db, env, companyId: co.id as string, a: a.id as string, b: b.id as string, c: c.id as string };
}

const input = (companyId: string, over: Partial<InvoiceInput> = {}): InvoiceInput => ({
  companyId, buyerName: 'New Customer', buyerIdType: 'none', invoiceDate: '2026-06-10', paymentType: 'cash',
  items: [{ name: 'Bricks', uom: 'Pcs', quantityMilli: 1_000_000, ratePaise: 500, taxCategory: 'taxable', gstRateBp: 500 }], ...over,
});

describe('upgrading a phone that already has data', () => {
  it('keeps every old invoice and its number', async () => {
    const { db, a, b, c } = await upgradedPhone();
    const nums = await Promise.all([a, b, c].map(async (id) => (await getInvoiceFull(db, id))!.invoice.invoice_number));
    expect(nums).toEqual(['SSFA/25-26/0001', 'SSFA/25-26/0002', 'SSFA/26-27/0003']);
  });
  it('carries on in the current year after the highest old number of that year, and restarts next year', async () => {
    const { db, env, companyId } = await upgradedPhone();
    const n1 = await issueInvoice(env, input(companyId));
    expect((await getInvoiceFull(db, n1))!.invoice.invoice_number).toBe('SSFA/26-27/0004');
    const next = await issueInvoice(env, input(companyId, { invoiceDate: '2027-04-02' }));
    expect((await getInvoiceFull(db, next))!.invoice.invoice_number).toBe('SSFA/27-28/0001');
  });
  it('lets an old issued invoice be edited, cancelled and its number reused', async () => {
    const { db, env, companyId, c } = await upgradedPhone();
    await issueInvoice(env, input(companyId, { id: c, invoiceDate: '2026-05-05', buyerName: 'Corrected' }));
    const full = (await getInvoiceFull(db, c))!;
    expect(full.invoice).toMatchObject({ invoice_number: 'SSFA/26-27/0003', buyer_name: 'Corrected', status: 'issued' });
    await cancelInvoice(env, c, 'wrong');
    await deleteCancelledInvoice(env, c);
    expect((await getNumberingState(env, companyId, '2026-06-10'))!.nextNumber).toBe('SSFA/26-27/0003');
  });
});
