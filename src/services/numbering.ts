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
    fyReset: !!company.invoice_fy_reset,
    deviceCode: String(company.device_code ?? ''),
  };
}

/** Highest number ever issued in the relevant sequence (cancelled invoices count: numbers are never reused). */
export async function highestIssuedSeq(env: StoreEnv, companyId: string, s: NumberingSettings, fy: string): Promise<number | null> {
  const params: (string | number)[] = [companyId, s.deviceCode];
  let where = `company_id = ? AND series = ? AND invoice_seq IS NOT NULL AND invoice_number IS NOT NULL`;
  if (s.fyReset) { where += ` AND fiscal_year = ?`; params.push(fy); }
  const r = await env.db.first<{ m: number | null }>(`SELECT MAX(invoice_seq) AS m FROM invoices WHERE ${where}`, params);
  return r?.m ?? null;
}

/** True when another invoice of this business already carries the number (cancelled ones included). */
export async function isNumberTaken(env: StoreEnv, companyId: string, number: string, exceptInvoiceId?: string): Promise<boolean> {
  const r = await env.db.first<{ n: number }>(
    `SELECT COUNT(*) AS n FROM invoices WHERE company_id = ? AND invoice_number = ? AND deleted_at IS NULL AND id <> ?`,
    [companyId, number, exceptInvoiceId ?? ''],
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
  let seq = suggestNextSeq(await highestIssuedSeq(env, companyId, s, fy), s.startNumber);
  // A pulled/manual invoice may already own the formatted text (e.g. a custom "11"); skip past it.
  for (let guard = 0; guard < 1000; guard++) {
    const number = formatInvoiceNumber(s, fy, seq, s.deviceCode);
    if (!(await isNumberTaken(env, companyId, number, exceptInvoiceId))) return { seq, number };
    seq += 1;
  }
  throw new Error('Could not find a free invoice number');
}

export async function getNumberingState(env: StoreEnv, companyId: string, invoiceDate: string): Promise<NumberingState | null> {
  const company = await getRow(env.db, 'companies', companyId);
  if (!company) return null;
  const settings = numberingOf(company);
  const fy = financialYearOf(invoiceDate);
  const params: (string | number)[] = [companyId, settings.deviceCode];
  let where = `company_id = ? AND series = ? AND invoice_seq IS NOT NULL AND invoice_number IS NOT NULL`;
  if (settings.fyReset) { where += ` AND fiscal_year = ?`; params.push(fy); }
  const last = await env.db.first<{ invoice_number: string }>(
    `SELECT invoice_number FROM invoices WHERE ${where} ORDER BY invoice_seq DESC, created_at DESC LIMIT 1`, params,
  );
  const next = await nextFreeNumber(env, companyId, settings, invoiceDate);
  return { settings, lastIssuedNumber: last?.invoice_number ?? null, nextSeq: next.seq, nextNumber: next.number };
}

export interface NumberingForm {
  mode: NumberingMode;
  prefix: string;
  startNumber: number;
  fyReset: boolean;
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
  // A year-reset sequence must show the year (else "1" repeats every year); turning the reset off
  // returns the automatic year format to plain numbers. Custom formats are left alone.
  const PLAIN = '{PREFIX}{SEQ}';
  const WITH_YEAR = '{PREFIX}{FYS}/{SEQ}';
  const hasYear = /\{FYS?\}/.test(cur.format);
  const format = f.format ?? (f.fyReset ? (hasYear ? cur.format : WITH_YEAR) : (cur.format === WITH_YEAR ? PLAIN : cur.format));
  const next: NumberingSettings = {
    mode: f.mode, prefix: f.prefix.trim(), format, seqPadding: f.seqPadding ?? cur.seqPadding,
    startNumber: f.startNumber, fyReset: f.fyReset, deviceCode: (f.deviceCode ?? cur.deviceCode).trim().toUpperCase(),
  };
  const bad = validateNumberingSettings(next);
  if (bad) throw new Error(bad);
  await saveRow(env, 'companies', {
    id: companyId, invoice_numbering_mode: next.mode, invoice_prefix: next.prefix, invoice_number_format: next.format,
    invoice_seq_padding: next.seqPadding, invoice_start_number: next.startNumber, invoice_fy_reset: next.fyReset, device_code: next.deviceCode,
  });
  return next;
}
