import { randomUUID } from 'crypto';
import { runMigrations } from '@/db/migrate';
import { getRow, saveRow, type StoreEnv } from '@/db/rowStore';
import { createNodeDb } from '@/test-utils/nodeDb';
import { FakeCloud } from '@/test-utils/fakeCloud';
import { SyncEngine } from '@/sync/engine';
import { listInvoices } from '@/repos/queries';
import { sortInvoicesAscending } from '@/export/invoiceHtml';
import { sortByInvoiceNumber, suggestNextSeq, trailingNumber, validateNumberingSettings, DEFAULT_NUMBERING } from '@/domain/invoiceNumber';
import { cancelInvoice, deleteCancelledInvoice, getInvoiceFull, issueInvoice, renumberUnsyncedInvoice, saveDraft, type InvoiceInput } from '../invoiceService';
import { getNumberingState, saveNumberingSettings } from '../numbering';

const DUP = /already in use/;

async function setup(userId = 'u1', company: Record<string, unknown> = {}) {
  const db = createNodeDb();
  await runMigrations(db);
  const env: StoreEnv = { db, clock: { now: () => new Date().toISOString() }, uuid: randomUUID, userId };
  const co = await saveRow(env, 'companies', {
    name: 'Shree Sai', state_code: '08', invoice_prefix: '', invoice_number_format: '{PREFIX}{SEQ}', invoice_seq_padding: 0, ...company,
  });
  return { db, env, companyId: co.id as string };
}

const input = (companyId: string, over: Partial<InvoiceInput> = {}): InvoiceInput => ({
  companyId, buyerName: 'ABC Traders', buyerIdType: 'none', invoiceDate: '2026-06-10', paymentType: 'cash',
  items: [{ name: 'Bricks', uom: 'Pcs', quantityMilli: 1_000_000, ratePaise: 500, taxCategory: 'taxable', gstRateBp: 500 }],
  ...over,
});
const numberOf = async (db: StoreEnv['db'], id: string) => (await getInvoiceFull(db, id))!.invoice.invoice_number;

describe('numbering helpers', () => {
  it('reads the numeric part from the end of a number', () => {
    expect(trailingNumber('1')).toBe(1);
    expect(trailingNumber('1050')).toBe(1050);
    expect(trailingNumber('SSFA/26-27/0012')).toBe(12);
    expect(trailingNumber('A15')).toBe(15);
    expect(trailingNumber('ABC')).toBeNull();
    expect(trailingNumber('1234567890')).toBeNull(); // too long for the integer column
  });
  it('suggests highest + 1 but never below the starting number', () => {
    expect(suggestNextSeq(null, 1)).toBe(1);
    expect(suggestNextSeq(10, 1)).toBe(11);
    expect(suggestNextSeq(null, 101)).toBe(101);
    expect(suggestNextSeq(5, 101)).toBe(101);
    expect(suggestNextSeq(150, 101)).toBe(151);
  });
  it('sorts numerically, never as text', () => {
    const rows = [100, 9, 1, 20, 3, 11, 2, 10].map((n) => ({ fiscalYear: '2026-27', series: '', seq: n, number: String(n) }));
    expect(sortByInvoiceNumber(rows, (r) => r).map((r) => r.seq)).toEqual([1, 2, 3, 9, 10, 11, 20, 100]);
    expect(sortByInvoiceNumber(rows, (r) => r, true).map((r) => r.seq)).toEqual([100, 20, 11, 10, 9, 3, 2, 1]);
  });
  it('groups by financial year only when numbering actually restarts', () => {
    const continuous = [{ fy: '2025-26', seq: 5 }, { fy: '2026-27', seq: 3 }].map((x) => ({ fiscalYear: x.fy, series: '', seq: x.seq, number: String(x.seq) }));
    expect(sortByInvoiceNumber(continuous, (r) => r).map((r) => r.seq)).toEqual([3, 5]); // one running sequence
    const restarting = [{ fy: '2026-27', seq: 1 }, { fy: '2025-26', seq: 40 }, { fy: '2026-27', seq: 2 }, { fy: '2025-26', seq: 1 }].map((x) => ({ fiscalYear: x.fy, series: '', seq: x.seq, number: String(x.seq) }));
    expect(sortByInvoiceNumber(restarting, (r) => r).map((r) => `${r.fiscalYear}#${r.seq}`)).toEqual(['2025-26#1', '2025-26#40', '2026-27#1', '2026-27#2']);
  });
  it('validates the settings; the year is not needed in the number because it is part of the key', () => {
    expect(validateNumberingSettings(DEFAULT_NUMBERING)).toBeNull();
    expect(validateNumberingSettings({ ...DEFAULT_NUMBERING, startNumber: 0 })).toMatch(/1 or more/);
    expect(validateNumberingSettings({ ...DEFAULT_NUMBERING, prefix: 'TOOLONGPREFIX' })).toMatch(/at most 8/);
    expect(validateNumberingSettings({ ...DEFAULT_NUMBERING, prefix: 'ABCDEFGH', startNumber: 999_999_999 })).toMatch(/16 characters/);
  });
});

describe('automatic numbering (default)', () => {
  it('starts at 1 and counts up as plain numbers', async () => {
    const { db, env, companyId } = await setup();
    expect((await getNumberingState(env, companyId, '2026-06-10'))!.nextNumber).toBe('1');
    const a = await issueInvoice(env, input(companyId));
    const b = await issueInvoice(env, input(companyId));
    expect([await numberOf(db, a), await numberOf(db, b)]).toEqual(['1', '2']);
    expect((await getNumberingState(env, companyId, '2026-06-10'))!).toMatchObject({ lastIssuedNumber: '2', nextNumber: '3' });
  });

  it('follows the HIGHEST issued number, not the invoice count; skipped numbers stay skipped', async () => {
    const { db, env, companyId } = await setup();
    await issueInvoice(env, input(companyId));                                  // 1
    const jumped = await issueInvoice(env, input(companyId, { invoiceNumber: '15' }));
    expect(await numberOf(db, jumped)).toBe('15');
    const next = await issueInvoice(env, input(companyId));
    expect(await numberOf(db, next)).toBe('16');                                // not 3
  });

  it('allows any free number below the highest too (no forced consecutive numbering)', async () => {
    const { db, env, companyId } = await setup();
    await issueInvoice(env, input(companyId, { invoiceNumber: '100' }));
    const low = await issueInvoice(env, input(companyId, { invoiceNumber: '7' }));
    expect(await numberOf(db, low)).toBe('7');
    expect((await getNumberingState(env, companyId, '2026-06-10'))!.nextNumber).toBe('101');
  });

  it('never reuses a number: duplicates are refused with a friendly message, cancelled ones too', async () => {
    const { db, env, companyId } = await setup();
    const one = await issueInvoice(env, input(companyId));
    await issueInvoice(env, input(companyId));
    await expect(issueInvoice(env, input(companyId, { invoiceNumber: '1' }))).rejects.toThrow(DUP);
    await cancelInvoice(env, one, 'Wrong buyer');
    await expect(issueInvoice(env, input(companyId, { invoiceNumber: '1' }))).rejects.toThrow(DUP);
    expect(await numberOf(db, one)).toBe('1'); // keeps its number
    const t = await issueInvoice(env, input(companyId));
    expect(await numberOf(db, t)).toBe('3');
  });

  it('counts a cancelled highest invoice when suggesting the next number', async () => {
    const { env, companyId } = await setup();
    await issueInvoice(env, input(companyId));
    const two = await issueInvoice(env, input(companyId));
    await cancelInvoice(env, two, 'Mistake');
    expect((await getNumberingState(env, companyId, '2026-06-10'))!.nextNumber).toBe('3');
  });

  it('mentions the next free number when a typed number is taken', async () => {
    const { env, companyId } = await setup();
    await issueInvoice(env, input(companyId));
    await expect(issueInvoice(env, input(companyId, { invoiceNumber: '1' }))).rejects.toThrow(/Next free number: 2/);
  });

  it('does not let drafts consume numbers', async () => {
    const { db, env, companyId } = await setup();
    await saveDraft(env, input(companyId));
    await saveDraft(env, input(companyId));
    const a = await issueInvoice(env, input(companyId));
    expect(await numberOf(db, a)).toBe('1');
  });

  it('validates a typed number (length and characters)', async () => {
    const { env, companyId } = await setup();
    await expect(issueInvoice(env, input(companyId, { invoiceNumber: 'X'.repeat(17) }))).rejects.toThrow(/16 characters/);
    await expect(issueInvoice(env, input(companyId, { invoiceNumber: 'A B' }))).rejects.toThrow(/letters, digits/);
  });

  it('records whether the number was automatic or typed, in the audit trail', async () => {
    const { db, env, companyId } = await setup();
    const a = await issueInvoice(env, input(companyId));
    const b = await issueInvoice(env, input(companyId, { invoiceNumber: '50' }));
    const src = async (id: string) => JSON.parse(String((await db.first<{ details: string }>(`SELECT details FROM invoice_audit_logs WHERE invoice_id=? AND action='issued'`, [id]))!.details)).number_source;
    expect(await src(a)).toBe('auto');
    expect(await src(b)).toBe('manual');
  });
});

describe('manual mode, start number, prefix and yearly restart', () => {
  it('manual mode requires a typed number but still hints the next free one', async () => {
    const { db, env, companyId } = await setup('u1', { invoice_numbering_mode: 'manual' });
    await expect(issueInvoice(env, input(companyId))).rejects.toThrow(/Enter an invoice number/);
    const id = await issueInvoice(env, input(companyId, { invoiceNumber: '1050' }));
    expect(await numberOf(db, id)).toBe('1050');
    expect((await getNumberingState(env, companyId, '2026-06-10'))!.nextNumber).toBe('1051');
  });

  it('a starting number is used when nothing is issued yet, and ignored once it is below the highest', async () => {
    const { db, env, companyId } = await setup('u1', { invoice_start_number: 101 });
    const a = await issueInvoice(env, input(companyId));
    expect(await numberOf(db, a)).toBe('101');
    await saveNumberingSettings(env, companyId, { mode: 'auto', prefix: '', startNumber: 5, fyReset: false });
    const b = await issueInvoice(env, input(companyId));
    expect(await numberOf(db, b)).toBe('102');
  });

  it('an optional prefix is added; the numeric part still drives the sequence', async () => {
    const { db, env, companyId } = await setup();
    await saveNumberingSettings(env, companyId, { mode: 'auto', prefix: 'SS-', startNumber: 1, fyReset: false });
    const a = await issueInvoice(env, input(companyId));
    const b = await issueInvoice(env, input(companyId));
    expect([await numberOf(db, a), await numberOf(db, b)]).toEqual(['SS-1', 'SS-2']);
    expect(trailingNumber('SS-2')).toBe(2);
  });

  it('every financial year starts again at plain 1, 2, 3 and the year is part of the key', async () => {
    const { db, env, companyId } = await setup();
    const a1 = await issueInvoice(env, input(companyId, { invoiceDate: '2026-03-10' })); // 2025-26
    const b1 = await issueInvoice(env, input(companyId, { invoiceDate: '2026-06-11' })); // 2026-27
    const b2 = await issueInvoice(env, input(companyId, { invoiceDate: '2026-07-01' }));
    const c1 = await issueInvoice(env, input(companyId, { invoiceDate: '2027-04-01' })); // 2027-28
    expect([a1, b1, b2, c1].length).toBe(4);
    expect(await Promise.all([a1, b1, b2, c1].map((x) => numberOf(db, x)))).toEqual(['1', '1', '2', '1']);
    const years = (await Promise.all([a1, b1, b2, c1].map(async (x) => (await getInvoiceFull(db, x))!.invoice.fiscal_year)));
    expect(years).toEqual(['2025-26', '2026-27', '2026-27', '2027-28']);
    expect((await getNumberingState(env, companyId, '2026-08-01'))!.nextNumber).toBe('3');
  });

  it('a deleted invoice gives its number back: the next invoice reuses it', async () => {
    const { db, env, companyId } = await setup();
    const one = await issueInvoice(env, input(companyId));
    const two = await issueInvoice(env, input(companyId));
    const three = await issueInvoice(env, input(companyId));
    expect(three).toBeTruthy();
    await cancelInvoice(env, two, 'wrong buyer');
    await deleteCancelledInvoice(env, two);
    expect((await getNumberingState(env, companyId, '2026-06-10'))!.nextNumber).toBe('2');
    const again = await issueInvoice(env, input(companyId));
    expect(await numberOf(db, again)).toBe('2');
    expect(await numberOf(db, one)).toBe('1');
    expect((await getNumberingState(env, companyId, '2026-06-10'))!.nextNumber).toBe('4');
    // deleting the highest one frees that number too
    await cancelInvoice(env, three, 'duplicate');
    await deleteCancelledInvoice(env, three);
    expect((await getNumberingState(env, companyId, '2026-06-10'))!.nextNumber).toBe('3');
  });

  it('refuses invalid settings and leaves existing invoices untouched', async () => {
    const { db, env, companyId } = await setup();
    const a = await issueInvoice(env, input(companyId));
    await expect(saveNumberingSettings(env, companyId, { mode: 'auto', prefix: '', startNumber: 0 })).rejects.toThrow(/1 or more/);
    await expect(saveNumberingSettings(env, companyId, { mode: 'auto', prefix: '', startNumber: 1, format: 'NOSEQ' })).rejects.toThrow(/must contain \{SEQ\}/);
    expect(await numberOf(db, a)).toBe('1');
  });
});

describe('display, sorting and export order', () => {
  it('lists, sorts and exports by numeric invoice number', async () => {
    const { db, env, companyId } = await setup();
    const ids: string[] = [];
    for (const n of ['10', '2', '100', '9', '1', '11']) ids.push(await issueInvoice(env, input(companyId, { invoiceNumber: n })));
    const asc = await listInvoices(db, { sort: 'number', desc: false });
    expect(asc.map((r) => r.invoice_number)).toEqual(['1', '2', '9', '10', '11', '100']);
    const desc = await listInvoices(db, { sort: 'number' });
    expect(desc.map((r) => r.invoice_number)).toEqual(['100', '11', '10', '9', '2', '1']);
    const fulls = await Promise.all(ids.map((id) => getInvoiceFull(db, id)));
    expect(sortInvoicesAscending(fulls.map((f) => f!)).map((f) => f.invoice.invoice_number)).toEqual(['1', '2', '9', '10', '11', '100']);
  });
});

describe('offline devices', () => {
  it('two phones that both issue "1" offline: second upload is held as a conflict, then renumbered only on request', async () => {
    const cloud = new FakeCloud('u1');
    const d1 = await setup('u1');
    // second phone: same account, same company id, separate database
    const db2 = createNodeDb();
    await runMigrations(db2);
    const env2: StoreEnv = { db: db2, clock: d1.env.clock, uuid: randomUUID, userId: 'u1' };
    const co = (await getRow(d1.db, 'companies', d1.companyId))!;
    await saveRow(env2, 'companies', { ...co, id: d1.companyId });

    const e1 = new SyncEngine({ env: d1.env, remote: cloud.asUser('u1') });
    const e2 = new SyncEngine({ env: env2, remote: cloud.asUser('u1') });
    await issueInvoice(d1.env, input(d1.companyId));
    const mine = await issueInvoice(env2, input(d1.companyId));
    await e1.run();
    const r = await e2.run();

    expect(r.conflicts).toBeGreaterThan(0);
    expect((await getRow(db2, 'invoices', mine))!.invoice_number).toBe('1'); // never silently changed
    expect(await renumberUnsyncedInvoice(env2, mine)).toBe('2');
    await expect(renumberUnsyncedInvoice(env2, mine, '1')).rejects.toThrow(DUP);
  });
});
