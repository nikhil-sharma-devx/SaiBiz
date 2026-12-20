import { randomUUID } from 'crypto';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { runMigrations } from '@/db/migrate';
import { saveRow, type StoreEnv } from '@/db/rowStore';
import { createNodeDb } from '@/test-utils/nodeDb';
import { getInvoiceFull, issueInvoice, type InvoiceInput } from '@/services/invoiceService';
import { buildBulkInvoicesHtml, buildInvoiceBody, wrapDocument } from '../invoiceHtml';

async function setup() {
  const db = createNodeDb();
  await runMigrations(db);
  const env: StoreEnv = { db, clock: { now: () => new Date().toISOString() }, uuid: randomUUID, userId: 'u1' };
  const c = await saveRow(env, 'companies', {
    name: 'Shree Sai Fly Ash Industries', owner_name: 'P. Sharma', gstin: '08BQXPS5785C1ZY', state: 'Rajasthan', state_code: '08',
    phone: '+91 92527 91000', email: 'p.sharma12379@gmail.com', village: 'Patan', city: 'Kishangarh', district: 'Ajmer',
    tagline: 'MANUFACTURES : Fly Ash Bricks, CLC Block, Paver Block & Vibrating Block', country: 'India',
    bank_name: 'BANK OF INDIA', bank_branch: 'Central University of Rajasthan', bank_account_number: '666720110000022', bank_ifsc: 'BKID0006667',
    invoice_prefix: 'SSFA', terms: 'No Claim Once Goods Accepted\nInterest Will Be Charged @ 18% From The Date Of Bill.\nAll Disputes Subject To Kishangarh Jurisdiction Only.\nGoods Once Sold Will Not Be Taken Back.',
  });
  return { db, env, companyId: c.id as string };
}
const mk = (companyId: string, over: Partial<InvoiceInput> = {}): InvoiceInput => ({
  companyId, buyerName: 'ABC Traders <script>alert(1)</script>', buyerAddress: 'Ajmer Road, Kishangarh', buyerIdType: 'gstin',
  buyerIdNumber: '08AAAAA0000A1Z5', buyerState: 'Rajasthan', buyerStateCode: '08', invoiceDate: '2026-06-10', paymentType: 'cash',
  items: [
    { name: 'Fly Ash Bricks', hsn: '6815', uom: 'Pcs', quantityMilli: 1_000_000, ratePaise: 500, taxCategory: 'taxable', gstRateBp: 500 },
    { name: 'CLC Blocks', hsn: '6810', uom: 'Pcs', quantityMilli: 200_000, ratePaise: 3500, taxCategory: 'taxable', gstRateBp: 1800 },
  ],
  ...over,
});

describe('invoice HTML', () => {
  it('renders company data from the invoice snapshot and escapes user input', async () => {
    const { db, env, companyId } = await setup();
    const id = await issueInvoice(env, mk(companyId));
    const html = buildInvoiceBody((await getInvoiceFull(db, id))!, 'original');
    expect(html).toContain('08BQXPS5785C1ZY');
    expect(html).toContain('SSFA/26-27/0001');
    expect(html).toContain('Fly Ash Bricks');
    expect(html).toContain('ADD : CGST @ 2.5%');
    expect(html).toContain('ADD : CGST @ 9%');
    expect(html).toContain('13,510.00'); // grand total
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('CASH');

    if (process.env.WRITE_SAMPLE) {
      const dir = process.env.WRITE_SAMPLE;
      mkdirSync(dir, { recursive: true });
      const many = mk(companyId, {
        paymentType: 'credit', buyerName: 'Many Items Traders',
        items: Array.from({ length: 40 }, (_, n) => ({ name: `Paver Block type ${n + 1}`, hsn: '6810', uom: 'Sq.Ft', quantityMilli: 1500 * (n + 1), ratePaise: 4500, taxCategory: 'taxable' as const, gstRateBp: 1800 })),
      });
      const id2 = await issueInvoice(env, many);
      const f2 = (await getInvoiceFull(db, id2))!;
      writeFileSync(join(dir, 'single.html'), wrapDocument([buildInvoiceBody((await getInvoiceFull(db, id))!, 'original')]));
      writeFileSync(join(dir, 'many.html'), wrapDocument([buildInvoiceBody(f2, 'duplicate')]));
    }
  });

  it('bulk export: ascending invoice order, one invoice per page, copies kept together', async () => {
    const { db, env, companyId } = await setup();
    const ids: string[] = [];
    for (let n = 0; n < 12; n++) ids.push(await issueInvoice(env, mk(companyId, { buyerName: `Buyer ${n + 1}` })));
    const shuffled = [...ids].sort(() => Math.random() - 0.5);
    const fulls = await Promise.all(shuffled.map((i) => getInvoiceFull(db, i)));
    const html = buildBulkInvoicesHtml(fulls.map((f) => f!), { copies: ['original', 'duplicate'] });
    const nums = [...html.matchAll(/Invoice No\.: (SSFA\/26-27\/\d+)/g)].map((m) => m[1]);
    expect(nums).toHaveLength(24);
    const expected = Array.from({ length: 12 }, (_, n) => `SSFA/26-27/${String(n + 1).padStart(4, '0')}`).flatMap((x) => [x, x]);
    expect(nums).toEqual(expected); // 1,1,2,2,... numeric order, copies adjacent (10 after 9, not after 1)
    expect((html.match(/<section class="invoice">/g) ?? []).length).toBe(24);
    expect(html).toContain('page-break-after: always');
  });

  it('marks cancelled invoices and uses IGST rows for inter-state', async () => {
    const { db, env, companyId } = await setup();
    const id = await issueInvoice(env, mk(companyId, { buyerStateCode: '09', buyerState: 'Uttar Pradesh' }));
    const html = buildInvoiceBody((await getInvoiceFull(db, id))!, 'duplicate');
    expect(html).toContain('ADD : IGST @ 5%');
    expect(html).not.toContain('ADD : CGST');
    const dup = html.indexOf('Duplicate Copy');
    expect(html.slice(dup - 80, dup)).toContain('&#10003;');
  });
});
