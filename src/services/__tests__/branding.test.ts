import { randomUUID } from 'crypto';
import { runMigrations } from '@/db/migrate';
import type { StoreEnv } from '@/db/rowStore';
import { createNodeDb } from '@/test-utils/nodeDb';
import { buildInvoiceBody } from '@/export/invoiceHtml';
import { clampScale, getBranding, saveBranding } from '../branding';

const IMG = 'data:image/png;base64,AAAA';

describe('logo and signature size', () => {
  it('starts at 100%, saves, and stays within 50 to 300', async () => {
    const db = createNodeDb(); await runMigrations(db);
    const env: StoreEnv = { db, clock: { now: () => new Date().toISOString() }, uuid: randomUUID, userId: 'u1' };
    expect(await getBranding(db)).toEqual({ logoScale: 100, signatureScale: 100 });
    await saveBranding(env, { logoScale: 180, signatureScale: 999 });
    expect(await getBranding(db)).toEqual({ logoScale: 180, signatureScale: 300 });
    await saveBranding(env, { logoScale: 10, signatureScale: 120 });
    expect(await getBranding(db)).toEqual({ logoScale: 50, signatureScale: 120 });
    expect(clampScale('abc')).toBe(100);
  });
  it('draws the logo and signature at the chosen size on the bill', () => {
    const full = { invoice: { company_snapshot: { name: 'X' }, invoice_number: '1', invoice_date: '2026-06-10' }, items: [], taxSummary: [], payments: [], paidPaise: 0, outstandingPaise: 0, paymentStatus: 'unpaid' } as never;
    const html = buildInvoiceBody(full, 'original', { logoData: IMG, signatureData: IMG, logoScale: 200, signatureScale: 150 });
    expect(html).toContain('width:140px;height:140px');
    expect(html).toContain('height:51px');
    expect(buildInvoiceBody(full, 'original', { logoData: IMG, signatureData: IMG })).toContain('width:70px;height:70px');
  });
});
