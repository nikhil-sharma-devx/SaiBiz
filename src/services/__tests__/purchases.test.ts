import { randomUUID } from 'crypto';
import { runMigrations } from '@/db/migrate';
import { saveRow, type StoreEnv } from '@/db/rowStore';
import { createNodeDb } from '@/test-utils/nodeDb';
import { FakeCloud } from '@/test-utils/fakeCloud';
import { SyncEngine } from '@/sync/engine';
import { calculatePurchase, proportionalReturn, purchasePaymentStatus } from '@/domain/purchaseCalc';
import { gstPosition, listPurchases, payablesSummary, supplierBalances, supplierLedger } from '@/repos/purchaseQueries';
import { stockLevels } from '@/repos/queries';
import { GST_DISCLAIMER, gstSummaryTable, payablesTable, purchaseRegisterSheet, purchaseRegisterTable } from '@/export/purchaseReports';
import { saveSupplier, SupplierError, type SupplierInput } from '../supplierService';
import {
  cancelPurchase, finalizePurchase, getPurchaseFull, purchaseBalance, recordPurchasePayment, recordPurchaseReturn, savePurchaseDraft,
  deletePurchaseDraft, restorePurchaseDraft, setItcClaim, setItemItc, voidPurchasePayment, DUPLICATE_BILL_MESSAGE, type PurchaseInput,
} from '../purchaseService';

// 27AAPFU0939F1ZV is a checksum-valid GSTIN used in the GST domain tests.
const GSTIN = '27AAPFU0939F1ZV';
const supplierIn = (over: Partial<SupplierInput> = {}): SupplierInput => ({ name: 'Rajasthan Fly Ash Co', registrationType: 'registered', stateCode: '08', ...over });

async function setup(opts: { inventory?: boolean } = {}) {
  const db = createNodeDb();
  await runMigrations(db);
  const env: StoreEnv = { db, clock: { now: () => new Date().toISOString() }, uuid: randomUUID, userId: 'u1' };
  const co = await saveRow(env, 'companies', { name: 'Shree Sai', state_code: '08', inventory_enabled: !!opts.inventory });
  const sup = await saveSupplier(env, supplierIn());
  return { db, env, companyId: co.id as string, supplierId: sup.id as string };
}

const bill = (supplierId: string, over: Partial<PurchaseInput> = {}): PurchaseInput => ({
  supplierId, supplierInvoiceNo: 'INV/0099', purchaseDate: '2026-06-10',
  items: [{ name: 'Fly ash', uom: 'Ton', quantityMilli: 10_000, ratePaise: 100_000, discountPaise: 0, taxCategory: 'taxable', gstRateBp: 500 }],
  ...over,
});
const TODAY = '2026-07-01';

describe('calculatePurchase', () => {
  it('applies per-line discount before tax and splits CGST/SGST', () => {
    const r = calculatePurchase({ supply: 'intra', lines: [{ quantityMilli: 10_000, ratePaise: 100_000, discountPaise: 50_000, gstRateBp: 500 }] });
    // 10 x 1000.00 = 10,000.00 gross; less 500.00 = 9,500.00 taxable; 5% = 475.00 => 237.50 + 237.50
    expect(r.lines[0]).toMatchObject({ grossPaise: 1_000_000, taxablePaise: 950_000, cgstPaise: 23_750, sgstPaise: 23_750, igstPaise: 0 });
    expect(r.totals.grandTotalPaise).toBe(997_500);
  });
  it('uses IGST only for inter-state supply, never mixed with CGST/SGST', () => {
    const r = calculatePurchase({ supply: 'inter', lines: [{ quantityMilli: 1000, ratePaise: 100_000, gstRateBp: 1800 }] });
    expect(r.lines[0]).toMatchObject({ cgstPaise: 0, sgstPaise: 0, igstPaise: 18_000 });
  });
  it('never assumes ITC is eligible: taxed lines default to pending', () => {
    const r = calculatePurchase({ supply: 'intra', lines: [{ quantityMilli: 1000, ratePaise: 100_000, gstRateBp: 1800 }] });
    expect(r.lines[0]!.itcStatus).toBe('pending');
    expect(r.itc.eligible.totalPaise).toBe(0);
    expect(r.itc.pending.totalPaise).toBe(18_000);
  });
  it('splits ITC totals by status and they add up to the tax', () => {
    const r = calculatePurchase({
      supply: 'intra',
      lines: [
        { quantityMilli: 1000, ratePaise: 100_000, gstRateBp: 1800, itcStatus: 'eligible' },
        { quantityMilli: 1000, ratePaise: 50_000, gstRateBp: 1800, itcStatus: 'ineligible' },
        { quantityMilli: 1000, ratePaise: 20_000, gstRateBp: 0 },
      ],
    });
    expect(r.itc.eligible.totalPaise).toBe(18_000);
    expect(r.itc.ineligible.totalPaise).toBe(9_000);
    expect(r.lines[2]!.itcStatus).toBe('not_applicable');
    const sum = Object.values(r.itc).reduce((a, h) => a + h.totalPaise, 0);
    expect(sum).toBe(r.totals.totalTaxPaise);
  });
  it('keeps round-off exactly as entered and rejects a discount above the line value', () => {
    const r = calculatePurchase({ supply: 'intra', roundOffPaise: -20, lines: [{ quantityMilli: 1000, ratePaise: 10_001, gstRateBp: 500 }] });
    expect(r.totals.roundOffPaise).toBe(-20);
    expect(() => calculatePurchase({ supply: 'intra', lines: [{ quantityMilli: 1000, ratePaise: 100, discountPaise: 101, gstRateBp: 0 }] })).toThrow(/discount/);
  });
  it('returns reverse exactly what was charged, even over several partial returns', () => {
    const line = { quantityMilli: 3000, taxablePaise: 10_000, cgstBp: 250, sgstBp: 250, igstBp: 0, itcStatus: 'eligible' as const };
    const a = proportionalReturn(line, 1000, 0), b = proportionalReturn(line, 1000, 1000), c = proportionalReturn(line, 1000, 2000);
    expect(a.taxablePaise + b.taxablePaise + c.taxablePaise).toBe(10_000);
    expect(() => proportionalReturn(line, 1, 3000)).toThrow(/more than/);
  });
  it('computes payable status without touching the bill total', () => {
    expect(purchasePaymentStatus(100_000, 0, 0, '2026-06-30', '2026-07-01')).toMatchObject({ status: 'overdue', outstandingPaise: 100_000 });
    expect(purchasePaymentStatus(100_000, 40_000, 0, null, '2026-07-01')).toMatchObject({ status: 'partial', outstandingPaise: 60_000 });
    expect(purchasePaymentStatus(100_000, 70_000, 30_000, null, '2026-07-01').status).toBe('paid');
  });
});

describe('suppliers', () => {
  it('validates GSTIN, PAN and IFSC with plain messages, and rejects a duplicate GSTIN', async () => {
    const { env } = await setup();
    await expect(saveSupplier(env, supplierIn({ gstin: '27AAAAA0000A1Z5X' }))).rejects.toThrow(SupplierError);
    await expect(saveSupplier(env, supplierIn({ pan: 'bad' }))).rejects.toThrow(/PAN/);
    await expect(saveSupplier(env, supplierIn({ bankIfsc: 'XX' }))).rejects.toThrow(/IFSC/);
    await expect(saveSupplier(env, supplierIn({ registrationType: 'unregistered', gstin: GSTIN }))).rejects.toThrow(/unregistered/i);
    const s = await saveSupplier(env, supplierIn({ name: 'Maharashtra Cement', gstin: GSTIN, stateCode: undefined }));
    expect(s.state_code).toBe('27'); // derived from the GSTIN
    await expect(saveSupplier(env, supplierIn({ name: 'Other', gstin: GSTIN }))).rejects.toThrow(/already exists/);
  });
});

describe('purchase bills', () => {
  it('stores the supplier invoice number exactly as typed, apart from the internal id', async () => {
    const { db, env, supplierId } = await setup();
    const id = await finalizePurchase(env, bill(supplierId, { supplierInvoiceNo: '  AB/2026-27/00123 ' }));
    const f = (await getPurchaseFull(db, id))!;
    expect(f.purchase.supplier_invoice_no).toBe('AB/2026-27/00123'); // only outer spaces trimmed
    expect(f.purchase.id).not.toBe(f.purchase.supplier_invoice_no);
    expect(f.purchase).toMatchObject({ status: 'finalized', supply_type: 'intra', cgst_paise: 25_000, sgst_paise: 25_000, grand_total_paise: 1_050_000 });
  });
  it('drafts are editable, need no bill number, and are not in the register by default', async () => {
    const { db, env, supplierId } = await setup();
    const id = await savePurchaseDraft(env, bill(supplierId, { supplierInvoiceNo: '' }));
    expect((await listPurchases(db)).length).toBe(0);
    expect((await listPurchases(db, { includeDrafts: true })).length).toBe(1);
    await finalizePurchase(env, bill(supplierId, { id, supplierInvoiceNo: 'A-1' }));
    expect((await listPurchases(db)).length).toBe(1);
  });
  it('rejects a duplicate bill number for the same supplier but allows it for another supplier', async () => {
    const { env, supplierId } = await setup();
    await finalizePurchase(env, bill(supplierId));
    await expect(finalizePurchase(env, bill(supplierId))).rejects.toThrow(DUPLICATE_BILL_MESSAGE);
    const other = await saveSupplier(env, supplierIn({ name: 'Second Supplier' }));
    await expect(finalizePurchase(env, bill(other.id as string))).resolves.toBeTruthy();
  });
  it('requires a supplier, a bill number and at least one item to finalize', async () => {
    const { env, supplierId } = await setup();
    await expect(finalizePurchase(env, bill(supplierId, { supplierInvoiceNo: '' }))).rejects.toThrow(/bill number/);
    await expect(finalizePurchase(env, bill(supplierId, { items: [] }))).rejects.toThrow(/at least one item/);
    await expect(finalizePurchase(env, { ...bill(supplierId), supplierId: null })).rejects.toThrow(/supplier/i);
  });
  it('a finalized purchase can be corrected in place but not turned back into a draft', async () => {
    const { db, env, supplierId } = await setup();
    const id = await finalizePurchase(env, bill(supplierId));
    await expect(savePurchaseDraft(env, bill(supplierId, { id }))).rejects.toThrow(/back to a draft/);
    await finalizePurchase(env, bill(supplierId, { id, notes: 'Corrected' }));
    expect((await getPurchaseFull(db, id))!.purchase).toMatchObject({ status: 'finalized', notes: 'Corrected' });
  });
  it('uses IGST when the supplier is in another state', async () => {
    const { db, env } = await setup();
    const far = await saveSupplier(env, supplierIn({ name: 'Gujarat Supplier', stateCode: '24' }));
    const id = await finalizePurchase(env, bill(far.id as string));
    expect((await getPurchaseFull(db, id))!.purchase).toMatchObject({ supply_type: 'inter', igst_paise: 50_000, cgst_paise: 0, sgst_paise: 0 });
  });
  it('audits every step', async () => {
    const { db, env, supplierId } = await setup();
    const id = await finalizePurchase(env, bill(supplierId));
    expect((await getPurchaseFull(db, id))!.audit.map((a) => a.action)).toContain('finalized');
  });
});

describe('ITC classification', () => {
  it('starts as pending, can be set per line with a reason, and is audited', async () => {
    const { db, env, supplierId } = await setup();
    const id = await finalizePurchase(env, bill(supplierId));
    let f = (await getPurchaseFull(db, id))!;
    expect(f.purchase).toMatchObject({ itc_pending_paise: 50_000, itc_eligible_paise: 0 });
    await setItemItc(env, f.items[0]!.id as string, 'ineligible', 'Blocked credit');
    f = (await getPurchaseFull(db, id))!;
    expect(f.purchase).toMatchObject({ itc_pending_paise: 0, itc_ineligible_paise: 50_000 });
    expect(f.audit.some((a) => a.action === 'itc_changed')).toBe(true);
  });
  it('refuses "not applicable" on a taxed line and "eligible" on a zero-tax line', async () => {
    const { db, env, supplierId } = await setup();
    const id = await finalizePurchase(env, bill(supplierId));
    const item = (await getPurchaseFull(db, id))!.items[0]!;
    await expect(setItemItc(env, item.id as string, 'not_applicable')).rejects.toThrow(/GST was charged/);
    const zero = await finalizePurchase(env, bill(supplierId, { supplierInvoiceNo: 'Z1', items: [{ name: 'Exempt', uom: 'Pcs', quantityMilli: 1000, ratePaise: 100, taxCategory: 'exempt', gstRateBp: 0 }] }));
    await expect(setItemItc(env, (await getPurchaseFull(db, zero))!.items[0]!.id as string, 'eligible')).rejects.toThrow(/No GST/);
  });
  it('can only be marked claimed with eligible ITC and a valid month', async () => {
    const { env, supplierId } = await setup();
    const id = await finalizePurchase(env, bill(supplierId));
    await expect(setItcClaim(env, id, { status: 'claimed', period: '2026-07' })).rejects.toThrow(/no eligible ITC/);
  });
});

describe('supplier payments', () => {
  it('supports several payments, computes the balance and never changes the bill total', async () => {
    const { db, env, supplierId } = await setup();
    const id = await finalizePurchase(env, bill(supplierId, { dueDate: '2026-07-31' }));
    await recordPurchasePayment(env, { purchaseId: id, amountPaise: 300_000, date: '2026-06-12', method: 'UPI', reference: 'UTR1' });
    expect(await purchaseBalance(db, id, TODAY)).toMatchObject({ paidPaise: 300_000, outstandingPaise: 750_000, status: 'partial' });
    await recordPurchasePayment(env, { purchaseId: id, amountPaise: 750_000, date: '2026-06-20', method: 'Cash' });
    expect(await purchaseBalance(db, id, TODAY)).toMatchObject({ outstandingPaise: 0, status: 'paid' });
    expect((await getPurchaseFull(db, id))!.purchase.grand_total_paise).toBe(1_050_000);
  });
  it('rejects overpayment and payment on a draft', async () => {
    const { env, supplierId } = await setup();
    const id = await finalizePurchase(env, bill(supplierId));
    await expect(recordPurchasePayment(env, { purchaseId: id, amountPaise: 1_050_001, date: '2026-06-12', method: 'Cash' })).rejects.toThrow(/more than/);
    const draft = await savePurchaseDraft(env, bill(supplierId, { supplierInvoiceNo: 'D' }));
    await expect(recordPurchasePayment(env, { purchaseId: draft, amountPaise: 100, date: '2026-06-12', method: 'Cash' })).rejects.toThrow(/finalized/);
  });
  it('voids a payment with a reason, restoring the balance, and keeps an audit trail', async () => {
    const { db, env, supplierId } = await setup();
    const id = await finalizePurchase(env, bill(supplierId));
    const pay = await recordPurchasePayment(env, { purchaseId: id, amountPaise: 500_000, date: '2026-06-12', method: 'Cash' });
    await expect(voidPurchasePayment(env, pay, ' ')).rejects.toThrow(/reason/);
    await voidPurchasePayment(env, pay, 'Entered twice');
    expect((await purchaseBalance(db, id, TODAY)).outstandingPaise).toBe(1_050_000);
    expect((await getPurchaseFull(db, id))!.audit.map((a) => a.action)).toEqual(expect.arrayContaining(['payment_recorded', 'payment_voided']));
  });
  it('blocks cancelling a bill that has payments, then allows it once voided', async () => {
    const { env, supplierId } = await setup();
    const id = await finalizePurchase(env, bill(supplierId));
    const pay = await recordPurchasePayment(env, { purchaseId: id, amountPaise: 100, date: '2026-06-12', method: 'Cash' });
    await expect(cancelPurchase(env, id, 'Wrong bill')).rejects.toThrow(/payments/);
    await voidPurchasePayment(env, pay, 'oops');
    await cancelPurchase(env, id, 'Wrong bill');
  });
});

describe('purchase returns', () => {
  it('records a credit note linked to the bill, reduces payable and reverses only eligible ITC', async () => {
    const { db, env, supplierId } = await setup();
    const id = await finalizePurchase(env, bill(supplierId));
    const f = (await getPurchaseFull(db, id))!;
    await setItemItc(env, f.items[0]!.id as string, 'eligible');
    await recordPurchaseReturn(env, { purchaseId: id, date: '2026-06-15', creditNoteNo: 'CN-1', lines: [{ itemId: f.items[0]!.id as string, quantityMilli: 4000 }] });
    const bal = await purchaseBalance(db, id, TODAY);
    expect(bal.returnedPaise).toBe(420_000); // 4 of 10 tons: 400,000 + 5% = 420,000
    expect(bal.outstandingPaise).toBe(1_050_000 - 420_000);
    const pos = await gstPosition(db, { from: '2026-06-01', to: '2026-06-30' });
    expect(pos.returns.itcReversalPaise).toBe(20_000);
    expect(pos.eligibleItcNetPaise).toBe(50_000 - 20_000);
  });
  it('cannot return more than was purchased', async () => {
    const { db, env, supplierId } = await setup();
    const id = await finalizePurchase(env, bill(supplierId));
    const item = (await getPurchaseFull(db, id))!.items[0]!;
    await recordPurchaseReturn(env, { purchaseId: id, date: '2026-06-15', lines: [{ itemId: item.id as string, quantityMilli: 9000 }] });
    await expect(recordPurchaseReturn(env, { purchaseId: id, date: '2026-06-16', lines: [{ itemId: item.id as string, quantityMilli: 2000 }] })).rejects.toThrow(/more than/);
  });
});

describe('inventory integration', () => {
  it('adds stock only for tracked products and only when inventory is on', async () => {
    const { db, env, supplierId } = await setup({ inventory: true });
    const tracked = await saveRow(env, 'products', { name: 'Fly ash', uom: 'Ton', track_inventory: true });
    const untracked = await saveRow(env, 'products', { name: 'Service', uom: 'Nos', track_inventory: false });
    const id = await finalizePurchase(env, bill(supplierId, {
      items: [
        { productId: tracked.id as string, name: 'Fly ash', uom: 'Ton', quantityMilli: 10_000, ratePaise: 100_000, taxCategory: 'taxable', gstRateBp: 500 },
        { productId: untracked.id as string, name: 'Service', uom: 'Nos', quantityMilli: 1000, ratePaise: 100, taxCategory: 'taxable', gstRateBp: 500 },
      ],
    }));
    let levels = await stockLevels(db);
    expect(levels).toHaveLength(1);
    expect(levels[0]).toMatchObject({ purchasedMilli: 10_000, remainingMilli: 10_000 });
    const item = (await getPurchaseFull(db, id))!.items[0]!;
    await recordPurchaseReturn(env, { purchaseId: id, date: '2026-06-15', lines: [{ itemId: item.id as string, quantityMilli: 3000 }] });
    levels = await stockLevels(db);
    expect(levels[0]).toMatchObject({ purchaseReturnedMilli: -3000, remainingMilli: 7000 });
  });
  it('records stock for tracked products only, and cancelling removes the stock-in', async () => {
    const off = await setup({ inventory: false });
    const untracked = await saveRow(off.env, 'products', { name: 'Service', uom: 'Nos', track_inventory: false });
    await finalizePurchase(off.env, bill(off.supplierId, { items: [{ productId: untracked.id as string, name: 'Service', uom: 'Nos', quantityMilli: 1000, ratePaise: 100, taxCategory: 'taxable', gstRateBp: 0 }] }));
    expect(await stockLevels(off.db)).toHaveLength(0);

    const on = await setup({ inventory: true });
    const p2 = await saveRow(on.env, 'products', { name: 'Fly ash', uom: 'Ton', track_inventory: true });
    const id = await finalizePurchase(on.env, bill(on.supplierId, { items: [{ productId: p2.id as string, name: 'Fly ash', uom: 'Ton', quantityMilli: 5000, ratePaise: 100, taxCategory: 'taxable', gstRateBp: 0 }] }));
    await cancelPurchase(on.env, id, 'Duplicate entry');
    expect((await stockLevels(on.db))[0]!.remainingMilli).toBe(0);
  });
});

describe('registers, payables and GST position', () => {
  it('filters the register by supplier, search text, payment status and ITC', async () => {
    const { db, env, supplierId } = await setup();
    const other = await saveSupplier(env, supplierIn({ name: 'Zed Traders' }));
    const a = await finalizePurchase(env, bill(supplierId, { supplierInvoiceNo: '9', dueDate: '2026-06-20' }));
    await finalizePurchase(env, bill(other.id as string, { supplierInvoiceNo: '10', purchaseDate: '2026-06-15' }));
    expect((await listPurchases(db, { supplierId })).length).toBe(1);
    expect((await listPurchases(db, { search: 'zed' })).length).toBe(1);
    expect((await listPurchases(db, { search: 'fly ash' })).length).toBe(2); // item name search
    expect((await listPurchases(db, { paymentStatus: 'overdue', today: TODAY })).map((r) => r.id)).toEqual([a]);
    expect((await listPurchases(db, { itc: 'pending' })).length).toBe(2);
    expect((await listPurchases(db, { itc: 'eligible' })).length).toBe(0);
    expect((await listPurchases(db, { range: { from: '2026-06-12', to: '2026-06-30' } })).length).toBe(1);
  });
  it('sorts supplier bill numbers numerically (9 before 10)', async () => {
    const { db, env, supplierId } = await setup();
    for (const n of ['10', '9', '100']) await finalizePurchase(env, bill(supplierId, { supplierInvoiceNo: n }));
    expect((await listPurchases(db, { sort: 'bill', desc: false })).map((r) => r.supplier_invoice_no)).toEqual(['9', '10', '100']);
  });
  it('shows payables per supplier and a supplier ledger that adds up', async () => {
    const { db, env, supplierId } = await setup();
    const id = await finalizePurchase(env, bill(supplierId));
    await recordPurchasePayment(env, { purchaseId: id, amountPaise: 250_000, date: '2026-06-12', method: 'Cash' });
    const [bal] = await supplierBalances(db, TODAY);
    expect(bal).toMatchObject({ purchasedPaise: 1_050_000, paidPaise: 250_000, outstandingPaise: 800_000 });
    expect((await payablesSummary(db, TODAY)).outstandingPaise).toBe(800_000);
    const led = await supplierLedger(db, supplierId, '2026-06-01', '2026-06-30');
    expect(led.closing).toBe(800_000);
    expect(led.entries.map((e) => e.kind)).toEqual(['purchase', 'payment']);
  });
  it('builds a GST position from sales and purchases, keeping eligible / ineligible / pending apart', async () => {
    const { db, env, supplierId } = await setup();
    const a = await finalizePurchase(env, bill(supplierId, { supplierInvoiceNo: 'E' }));
    const b = await finalizePurchase(env, bill(supplierId, { supplierInvoiceNo: 'I' }));
    await finalizePurchase(env, bill(supplierId, { supplierInvoiceNo: 'P' }));
    await setItemItc(env, (await getPurchaseFull(db, a))!.items[0]!.id as string, 'eligible');
    await setItemItc(env, (await getPurchaseFull(db, b))!.items[0]!.id as string, 'ineligible', 'Personal use');
    const pos = await gstPosition(db, { from: '2026-06-01', to: '2026-06-30' });
    expect(pos.input.eligible.totalPaise).toBe(50_000);
    expect(pos.input.ineligible.totalPaise).toBe(50_000);
    expect(pos.input.pending.totalPaise).toBe(50_000);
    expect(pos.input.totalPaise).toBe(150_000);
    expect(pos.output.totalPaise).toBe(0);
    expect(pos.netPositionPaise).toBe(-50_000); // only eligible ITC counts
  });
  it('does not count expenses as ITC', async () => {
    const { db, env } = await setup();
    await saveRow(env, 'expenses', { category: 'Electricity', amount_paise: 100_000, expense_date: '2026-06-10' });
    const pos = await gstPosition(db, { from: '2026-06-01', to: '2026-06-30' });
    expect(pos.input.totalPaise).toBe(0);
  });
});

describe('sync', () => {
  const engineFor = (env: StoreEnv, cloud: FakeCloud) => new SyncEngine({ env, remote: cloud.asUser(env.userId) });
  const count = (cloud: FakeCloud, table: string) => [...(cloud.tables.get(table)?.values() ?? [])].length;

  it('pushes suppliers, a finalized purchase, its items, payments and audit entries in a valid order', async () => {
    const { db, env, supplierId } = await setup();
    const cloud = new FakeCloud('u1');
    const id = await finalizePurchase(env, bill(supplierId));
    await recordPurchasePayment(env, { purchaseId: id, amountPaise: 100_000, date: '2026-06-12', method: 'Cash' });
    await engineFor(env, cloud).run();
    expect(await db.all(`SELECT * FROM sync_queue`)).toHaveLength(0);
    expect(count(cloud, 'suppliers')).toBe(1);
    expect(count(cloud, 'purchases')).toBe(1);
    expect(count(cloud, 'purchase_items')).toBe(1);
    expect(count(cloud, 'purchase_payments')).toBe(1);
    expect(count(cloud, 'purchase_audit_logs')).toBeGreaterThan(0);
  });

  it('pushes an ITC change on a finalized bill without tripping the immutability rule', async () => {
    const { db, env, supplierId } = await setup();
    const cloud = new FakeCloud('u1');
    const engine = engineFor(env, cloud);
    const id = await finalizePurchase(env, bill(supplierId));
    await engine.run();
    await setItemItc(env, (await getPurchaseFull(db, id))!.items[0]!.id as string, 'eligible');
    await engine.run();
    expect(await db.all(`SELECT * FROM sync_queue`)).toHaveLength(0);
    const server = [...cloud.tables.get('purchase_items')!.values()][0]!;
    expect(server.itc_status).toBe('eligible');
  });

  it('does not let a second phone overwrite a supplier bill number already used for that supplier', async () => {
    const cloud = new FakeCloud('u1');
    const a = await setup();
    await finalizePurchase(a.env, bill(a.supplierId));
    await engineFor(a.env, cloud).run();

    // Phone B restores from the cloud, then goes offline and enters the same supplier bill again.
    const dbB = createNodeDb();
    await runMigrations(dbB);
    const envB: StoreEnv = { db: dbB, clock: a.env.clock, uuid: randomUUID, userId: 'u1' };
    const engineB = engineFor(envB, cloud);
    await engineB.run();
    expect(await listPurchases(dbB)).toHaveLength(1);
    await expect(finalizePurchase(envB, bill(a.supplierId, { purchaseDate: '2026-06-11' }))).rejects.toThrow(DUPLICATE_BILL_MESSAGE);
    expect(count(cloud, 'purchases')).toBe(1);
  });
});

describe('exports', () => {
  it('purchase register PDF/Excel rows match the register and total to the bills', async () => {
    const { db, env, supplierId } = await setup();
    await finalizePurchase(env, bill(supplierId, { supplierInvoiceNo: 'A/1' }));
    await finalizePurchase(env, bill(supplierId, { supplierInvoiceNo: 'A/2' }));
    const rows = await listPurchases(db);
    const table = purchaseRegisterTable(rows, { from: '2026-06-01', to: '2026-06-30' });
    expect(table.rows).toHaveLength(2);
    expect(table.rows.map((r) => r[3]).sort()).toEqual(['A/1', 'A/2']);
    expect(table.totalsRow![6]).toBe('21,000.00');
    const sheet = purchaseRegisterSheet(rows);
    expect(sheet.rows).toHaveLength(2);
    expect(sheet.rows[0]!.length).toBe(sheet.headers.length);
  });
  it('GST summary export carries the not-for-filing label and never says return-ready', async () => {
    const { db } = await setup();
    const g = await gstPosition(db, { from: '2026-06-01', to: '2026-06-30' });
    const table = gstSummaryTable(g);
    expect(table.title).toBe('Indicative GST Summary – Verify before filing');
    expect(table.notes).toContain(GST_DISCLAIMER);
    expect(JSON.stringify(table)).not.toMatch(/ready to file|filing ready/i);
  });
  it('payables export totals the supplier balances', async () => {
    const { db, env, supplierId } = await setup();
    await finalizePurchase(env, bill(supplierId));
    const t = payablesTable(await supplierBalances(db, TODAY));
    expect(t.totalsRow![6]).toBe('10,500.00');
  });
});

describe('undo of a deleted purchase draft', () => {
  it('delete then restore brings the draft back with its lines; finalized bills cannot be restored this way', async () => {
    const { env, db, supplierId } = await setup();
    const id = await savePurchaseDraft(env, bill(supplierId, { supplierInvoiceNo: '' }));
    const before = (await getPurchaseFull(db, id))!;
    await deletePurchaseDraft(env, id);
    await restorePurchaseDraft(env, id);
    const after = (await getPurchaseFull(db, id))!;
    expect(after.items).toHaveLength(before.items.length);
    expect(after.purchase.deleted_at).toBeNull();
    await expect(restorePurchaseDraft(env, id)).rejects.toThrow('Draft not found');
    const fin = await finalizePurchase(env, bill(supplierId, { supplierInvoiceNo: 'INV/7001' }));
    await expect(restorePurchaseDraft(env, fin)).rejects.toThrow();
  });
});
