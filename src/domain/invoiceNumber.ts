/**
 * Invoice numbering.
 *
 * Default: plain numbers (1, 2, 3 ...). Prefix, financial-year reset and device series are
 * all OPTIONAL. The number shown on the invoice is `invoice_number` (text). The numeric part
 * used for "next number" and for sorting is stored separately as `invoice_seq` (integer), so
 * 2 sorts before 10 and "next" is always based on the HIGHEST number ever issued.
 *
 * Rules:
 *  - A number is allocated only when an invoice is ISSUED (drafts never consume one).
 *  - Issued and cancelled invoices keep their number forever; a number is never reused.
 *  - The suggestion is max(issued numbers) + 1, never "count of invoices + 1", so skipped
 *    numbers stay skipped.
 *
 * Multi-device trade-off (offline phones cannot talk to each other):
 *  - If two phones issue invoices offline using ONE shared sequence, both can pick the same
 *    next number. The cloud has UNIQUE(user, company, invoice_number), so the second upload is
 *    rejected and marked `conflict`; the owner then picks a new number explicitly. We never
 *    silently overwrite or auto-renumber an issued invoice.
 *  - To rule collisions out entirely, give each phone its own "device series" letter and add
 *    {DEV} to the format: phone A issues A1, A2..., phone B issues B1, B2...
 */

/** Indian financial year starts 1 April. "2026-27" */
export function financialYearOf(isoDate: string): string {
  const [y, m] = isoDate.split('-').map(Number) as [number, number];
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function financialYearRange(fy: string): { from: string; to: string } {
  const start = Number(fy.slice(0, 4));
  return { from: `${start}-04-01`, to: `${start + 1}-03-31` };
}

export type NumberingMode = 'auto' | 'manual';

export interface NumberFormatConfig {
  prefix: string;
  /** Tokens: {PREFIX} {FY}=2026-27 {FYS}=26-27 {DEV} {SEQ}; SEQ is zero-padded to seqPadding. */
  format: string;
  seqPadding: number;
}

export interface NumberingSettings extends NumberFormatConfig {
  mode: NumberingMode;
  /** First number used when nothing has been issued yet (or when it is higher than max + 1). */
  startNumber: number;
  /** Restart the sequence every financial year (the number then must include the year). */
  fyReset: boolean;
  /** Optional per-device series ("A", "B") so offline phones can never collide. */
  deviceCode: string;
}

/** Simple default: 1, 2, 3 ... with no prefix and no padding. */
export const DEFAULT_NUMBER_FORMAT: NumberFormatConfig = {
  prefix: '',
  format: '{PREFIX}{SEQ}',
  seqPadding: 0,
};

export const DEFAULT_NUMBERING: NumberingSettings = {
  ...DEFAULT_NUMBER_FORMAT, mode: 'auto', startNumber: 1, fyReset: false, deviceCode: '',
};

export function formatInvoiceNumber(cfg: NumberFormatConfig, fy: string, seq: number, deviceCode = ''): string {
  return cfg.format
    .replaceAll('{PREFIX}', cfg.prefix)
    .replaceAll('{FYS}', fy.slice(2))
    .replaceAll('{FY}', fy)
    .replaceAll('{DEV}', deviceCode)
    .replaceAll('{SEQ}', String(seq).padStart(cfg.seqPadding, '0'));
}

/**
 * The numeric part of an invoice number: its LAST group of digits ("SSFA/26-27/0012" -> 12,
 * "A15" -> 15, "1050" -> 1050). Null when there are no digits or the number is too large for
 * the integer column.
 */
export function trailingNumber(n: string): number | null {
  const m = /(\d+)(?!.*\d)/.exec(n);
  if (!m || m[1]!.length > 9) return null;
  return Number(m[1]);
}

/** Next suggestion = highest number ever issued + 1, but never below the configured start. */
export function suggestNextSeq(maxIssued: number | null, startNumber: number): number {
  return Math.max(startNumber > 0 ? startNumber : 1, (maxIssued ?? 0) + 1);
}

/** GST rule 46: at most 16 characters, only letters, digits, "/" and "-". */
export function validateInvoiceNumberFormat(n: string): string | null {
  if (n.length === 0) return 'Enter an invoice number.';
  if (n.length > 16) return 'An invoice number can have at most 16 characters (GST rule).';
  if (!/^[A-Za-z0-9/-]+$/.test(n)) return 'Use only letters, digits, "/" and "-" in an invoice number.';
  return null;
}

/**
 * Settings check. When numbers restart every financial year the number itself must contain the
 * year, otherwise "1" in 2026-27 and "1" in 2027-28 would be the same invoice number.
 */
export function validateNumberingSettings(s: NumberingSettings): string | null {
  if (!Number.isInteger(s.startNumber) || s.startNumber < 1 || s.startNumber > 999_999_999) return 'The starting number must be a whole number of 1 or more.';
  if (s.prefix.length > 8) return 'The prefix can have at most 8 characters.';
  if (s.prefix && !/^[A-Za-z0-9/-]+$/.test(s.prefix)) return 'Use only letters, digits, "/" and "-" in the prefix.';
  if (!s.format.includes('{SEQ}')) return 'The number format must contain {SEQ}.';
  if (s.fyReset && !/\{FYS?\}/.test(s.format)) return 'When numbers restart each financial year, the format must include the year ({FY} or {FYS}).';
  const sample = formatInvoiceNumber(s, '2026-27', s.startNumber, s.deviceCode);
  return validateInvoiceNumberFormat(sample);
}

export interface NumberSortKey { fiscalYear: string; series: string; seq: number | null; number: string | null }

/**
 * Sorts by the NUMERIC invoice number (1, 2, 9, 10, 11, 100), never as text.
 * Order: series, then (only if numbering restarts every year) financial year, then the number.
 * "Restarts every year" is detected from the data: the same sequence number appearing in two
 * different financial years of one series. Numbers without digits go last, ordered as text.
 */
export function sortByInvoiceNumber<T>(list: readonly T[], key: (t: T) => NumberSortKey, descending = false): T[] {
  const seen = new Map<string, string>();
  let restarts = false;
  for (const x of list) {
    const k = key(x);
    if (k.seq == null) continue;
    const id = `${k.series}|${k.seq}`;
    const prev = seen.get(id);
    if (prev !== undefined && prev !== k.fiscalYear) { restarts = true; break; }
    seen.set(id, k.fiscalYear);
  }
  const dir = descending ? -1 : 1;
  return [...list].sort((a, b) => {
    const x = key(a), y = key(b);
    const c = x.series.localeCompare(y.series)
      || (restarts ? x.fiscalYear.localeCompare(y.fiscalYear) : 0)
      || (x.seq ?? Number.MAX_SAFE_INTEGER) - (y.seq ?? Number.MAX_SAFE_INTEGER)
      || (x.number ?? '').localeCompare(y.number ?? '', undefined, { numeric: true });
    return c * dir;
  });
}
