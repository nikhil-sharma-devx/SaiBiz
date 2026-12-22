import type { Db } from '@/db/types';
import { getRow, type Plain } from '@/db/rowStore';
import { getInvoiceFull, type InvoiceFull } from '@/services/invoiceService';
import { getBranding } from '@/services/branding';
import { formatIndianNumber } from '@/domain/money';
import { buildBulkInvoicesHtml, sortInvoicesAscending, type CopyKind } from './invoiceHtml';
import { buildTableWorkbook, buildWorkbook, workbookToBase64, type TableSheet } from './excel';
import { loadCustomers } from './exportData';
import { buildReportHtml, type ReportTable } from './reportHtml';
import { htmlToPdf, writeXlsx, type GeneratedFile } from '@/platform/files';

/** Orchestrates data -> document -> file. UI calls these; they own no UI. */

/** Large selections are split so the WebView/PDF renderer never has to hold hundreds of pages at once. */
export const PDF_CHUNK = 60;

async function assetsFor(db: Db, companyId: string) {
  const c = await getRow(db, 'companies', companyId);
  const b = await getBranding(db);
  return { company: c, assets: { logoData: (c?.logo_data as string) ?? null, signatureData: (c?.signature_data as string) ?? null, logoScale: b.logoScale, signatureScale: b.signatureScale } };
}

export async function loadFulls(db: Db, ids: string[]): Promise<InvoiceFull[]> {
  const out: InvoiceFull[] = [];
  for (const id of ids) { const f = await getInvoiceFull(db, id); if (f) out.push(f); }
  return sortInvoicesAscending(out);
}

export interface PdfJob { fulls: InvoiceFull[]; copies: CopyKind[]; companyId: string; baseName: string; onProgress?: (done: number, total: number) => void }

export async function generateInvoicePdfs(db: Db, job: PdfJob): Promise<GeneratedFile[]> {
  const { assets } = await assetsFor(db, job.companyId);
  const sorted = sortInvoicesAscending(job.fulls);
  const parts: InvoiceFull[][] = [];
  for (let i = 0; i < sorted.length; i += PDF_CHUNK) parts.push(sorted.slice(i, i + PDF_CHUNK));
  const files: GeneratedFile[] = [];
  for (let p = 0; p < parts.length; p++) {
    const html = buildBulkInvoicesHtml(parts[p]!, { copies: job.copies, assets });
    files.push(await htmlToPdf(html, parts.length > 1 ? `${job.baseName}_part${p + 1}of${parts.length}` : job.baseName));
    job.onProgress?.(Math.min((p + 1) * PDF_CHUNK, sorted.length), sorted.length);
  }
  return files;
}

export async function generateInvoiceXlsx(db: Db, fulls: InvoiceFull[], baseName: string): Promise<GeneratedFile> {
  const customers = await loadCustomers(db, [...new Set(fulls.map((f) => f.invoice.customer_id as string | null).filter((x): x is string => !!x))]);
  return writeXlsx(workbookToBase64(buildWorkbook({ invoices: sortInvoicesAscending(fulls), customers })), baseName);
}

export async function generateReportPdf(db: Db, companyId: string, t: ReportTable, baseName: string): Promise<GeneratedFile> {
  const { company } = await assetsFor(db, companyId);
  const withCo: ReportTable = { ...t, company: { name: company?.name as string, gstin: (company?.gstin as string) ?? undefined, address: [company?.village, company?.city, company?.district].filter(Boolean).join(', ') } };
  return htmlToPdf(buildReportHtml(withCo), baseName);
}

export const generateTableXlsx = (sheets: TableSheet[], baseName: string) => writeXlsx(workbookToBase64(buildTableWorkbook(sheets)), baseName);

/** Message used for WhatsApp / share text. */
export function invoiceMessage(full: InvoiceFull): string {
  const i = full.invoice as Plain;
  const co = (i.company_snapshot as Plain | null)?.name ?? 'us';
  const d = String(i.invoice_date).split('-').reverse().join('/');
  const lines = [
    'Dear Customer,', '',
    `Please find attached your invoice from ${co}.`, '',
    `Invoice Number: ${i.invoice_number}`, `Invoice Date: ${d}`, `Total Amount: ₹${formatIndianNumber(Number(i.grand_total_paise), false)}`,
  ];
  if (full.outstandingPaise > 0) lines.push(`Outstanding Amount: ₹${formatIndianNumber(full.outstandingPaise, false)}`);
  lines.push('', 'Thank you for your business.');
  return lines.join('\n');
}

export function reminderMessage(name: string, company: string, outstanding: { number: string; date: string; due: number }[]): string {
  const total = outstanding.reduce((a, o) => a + o.due, 0);
  return [
    `Dear ${name},`, '', `This is a gentle reminder from ${company} regarding pending payment:`, '',
    ...outstanding.map((o) => `• Invoice ${o.number} (${o.date.split('-').reverse().join('/')}): ₹${formatIndianNumber(o.due, false)}`),
    '', `Total outstanding: ₹${formatIndianNumber(total, false)}`, '', 'Kindly arrange the payment at the earliest. Thank you.',
  ].join('\n');
}
