import { getRow, saveRow, type Plain, type StoreEnv } from '@/db/rowStore';
import {
  DEFAULT_NUMBERING, financialYearOf, formatInvoiceNumber, suggestNextSeq, validateNumberingSettings,
  type NumberingMode, type NumberingSettings,
} from '@/domain/invoiceNumber';

export const DUPLICATE_NUMBER_MESSAGE = 'This invoice number is already in use. Please choose another number.';

/** Reads the numbering options of a company row, falling back to the simple defaults. */
export function numberingOf(company: Plain): NumberingSettings {
  const mode = company.invoice_numbering_mode === 'manual' ? 'manual' : 'auto';
  return {
    mode,
    prefix: String(company.invoice_prefix ?? DEFAULT_NUMBERING.prefix),
    format: String(company.invoice_number_format ?? DEFAULT_NUMBERING.format),
    seqPadding: Number(company.invoice_seq_padding ?? DEFAULT_NUMBERING.seqPadding),
    startNumber: Number(company.invoice_start_number ?? 1) || 1,
    fyReset: true, // every financial year starts again at 1; the year is a separate part of the invoice's key
    deviceCode: String(company.device_code ?? ''),
  };
}

/**
 * Highest number in use in this financial year's sequence. Cancelled invoices count (a cancelled number stays used);
 * deleted invoices do not, so their number can be used again.
 */
export async function highestIssuedSeq(env: StoreEnv, companyId: string, s: NumberingSettings, fy: string): Promise<number | null> {
  const r = await env.db.first<{ m: number | null }>(
    `SELECT MAX(invoice_seq) AS m FROM invoices WHERE company_id = ? AND series = ? AND fiscal_year = ? AND invoice_seq IS NOT NULL AND invoice_number IS NOT NULL AND deleted_at IS NULL`,
    [companyId, s.deviceCode, fy]);
  return r?.m ?? null;
}

/** The lowest number of a deleted invoice that nobody uses now: the first one to hand out again. */
async function lowestFreedSeq(env: StoreEnv, companyId: string, s: NumberingSettings, fy: string, exceptInvoiceId?: string): Promise<number | null> {
  const r = await env.db.first<{ m: number | null }>(
    `SELECT MIN(d.invoice_seq) AS m FROM invoices d
      WHERE d.company_id = ? AND d.series = ? AND d.fiscal_year = ? AND d.deleted_at IS NOT NULL AND d.invoice_seq IS NOT NULL AND d.invoice_seq >= ? AND d.id <> ?
        AND NOT EXISTS (SELECT 1 FROM invoices x WHERE x.company_id = d.company_id AND x.series = d.series AND x.fiscal_year = d.fiscal_year AND x.invoice_seq = d.invoice_seq AND x.deleted_at IS NULL AND x.id <> ?)`,
    [companyId, s.deviceCode, fy, s.startNumber > 0 ? s.startNumber : 1, exceptInvoiceId ?? '', exceptInvoiceId ?? '']);
  return r?.m ?? null;
}

/** True when another invoice of this business already carries the number in this financial year (cancelled ones included, deleted ones not). */
export async function isNumberTaken(env: StoreEnv, companyId: string, number: string, fiscalYear: string, exceptInvoiceId?: string): Promise<boolean> {
  const r = await env.db.first<{ n: number }>(
    `SELECT COUNT(*) AS n FROM invoices WHERE company_id = ? AND fiscal_year = ? AND invoice_number = ? AND deleted_at IS NULL AND id <> ?`,
    [companyId, fiscalYear, number, exceptInvoiceId ?? ''],
  );
  return Number(r?.n ?? 0) > 0;
}

export interface NumberingState {
  settings: NumberingSettings;
  /** Number text of the invoice with the highest sequence, or null if none issued yet. */
  lastIssuedNumber: string | null;
  nextSeq: number;
  nextNumber: string;
}

/** Next number that is both after the highest issued one and not already used by any invoice. */
export async function nextFreeNumber(env: StoreEnv, companyId: string, s: NumberingSettings, invoiceDate: string, exceptInvoiceId?: string): Promise<{ seq: number; number: string }> {
  const fy = financialYearOf(invoiceDate);
  const freed = await lowestFreedSeq(env, companyId, s, fy, exceptInvoiceId);
  let seq = freed ?? suggestNextSeq(await highestIssuedSeq(env, companyId, s, fy), s.startNumber);
  // A pulled/manual invoice may already own the formatted text (e.g. a custom "11"); skip past it.
  for (let guard = 0; guard < 1000; guard++) {
    const number = formatInvoiceNumber(s, fy, seq, s.deviceCode);
    if (!(await isNumberTaken(env, companyId, number, fy, exceptInvoiceId))) return { seq, number };
    seq += 1;
  }
  throw new Error('Could not find a free invoice number');
}

export async function getNumberingState(env: StoreEnv, companyId: string, invoiceDate: string): Promise<NumberingState | null> {
  const company = await getRow(env.db, 'companies', companyId);
  if (!company) return null;
  const settings = numberingOf(company);
  const fy = financialYearOf(invoiceDate);
  const last = await env.db.first<{ invoice_number: string }>(
    `SELECT invoice_number FROM invoices WHERE company_id = ? AND series = ? AND fiscal_year = ? AND invoice_seq IS NOT NULL AND invoice_number IS NOT NULL AND deleted_at IS NULL ORDER BY invoice_seq DESC, created_at DESC LIMIT 1`,
    [companyId, settings.deviceCode, fy],
  );
  const next = await nextFreeNumber(env, companyId, settings, invoiceDate);
  return { settings, lastIssuedNumber: last?.invoice_number ?? null, nextSeq: next.seq, nextNumber: next.number };
}

export interface NumberingForm {
  mode: NumberingMode;
  prefix: string;
  startNumber: number;
  fyReset?: boolean;
  /** Advanced: kept only so existing setups with a custom format keep working. */
  format?: string;
  seqPadding?: number;
  deviceCode?: string;
}

/** Saves numbering options only. Past invoices are never renumbered. */
export async function saveNumberingSettings(env: StoreEnv, companyId: string, f: NumberingForm): Promise<NumberingSettings> {
  const company = await getRow(env.db, 'companies', companyId);
  if (!company) throw new Error('Business profile not found');
  const cur = numberingOf(company);
  // Numbers restart every financial year and the year is part of the invoice's key, so the number text stays plain.
  const format = f.format ?? cur.format;
  const next: NumberingSettings = {
    mode: f.mode, prefix: f.prefix.trim(), format, seqPadding: f.seqPadding ?? cur.seqPadding,
    startNumber: f.startNumber, fyReset: true, deviceCode: (f.deviceCode ?? cur.deviceCode).trim().toUpperCase(),
  };
  const bad = validateNumberingSettings(next);
  if (bad) throw new Error(bad);
  await saveRow(env, 'companies', {
    id: companyId, invoice_numbering_mode: next.mode, invoice_prefix: next.prefix, invoice_number_format: next.format,
    invoice_seq_padding: next.seqPadding, invoice_start_number: next.startNumber, invoice_fy_reset: true, device_code: next.deviceCode,
  });
  return next;
}
