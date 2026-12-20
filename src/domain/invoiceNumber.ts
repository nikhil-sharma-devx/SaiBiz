/**
 * Invoice numbering.
 *
 * Multi-device collision strategy (documented trade-off):
 *  - A number is allocated only when an invoice is ISSUED (drafts have none), so abandoned
 *    drafts never leave gaps.
 *  - Sequences are scoped to (user, company, financial year, series). `series` is the
 *    optional per-device code (e.g. "A", "B") that the owner can include via the {DEV}
 *    token. Two devices using different device codes can never collide offline.
 *  - If the owner uses ONE shared sequence across devices, two offline devices can issue the
 *    same number. The cloud has UNIQUE(user_id, company_id, invoice_number) so the second
 *    upload is rejected and marked `conflict`; the user must renumber explicitly. We never
 *    silently overwrite or auto-renumber an issued invoice.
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

export interface NumberFormatConfig {
  prefix: string;
  /** Tokens: {PREFIX} {FY}=2026-27 {FYS}=26-27 {DEV} {SEQ}; SEQ is zero-padded to seqPadding. */
  format: string;
  seqPadding: number;
}

export const DEFAULT_NUMBER_FORMAT: NumberFormatConfig = {
  prefix: 'SSFA',
  format: '{PREFIX}/{FYS}/{SEQ}',
  seqPadding: 4,
};

export function formatInvoiceNumber(
  cfg: NumberFormatConfig,
  fy: string,
  seq: number,
  deviceCode = '',
): string {
  const out = cfg.format
    .replaceAll('{PREFIX}', cfg.prefix)
    
    .replaceAll('{FYS}', fy.slice(2))
    .replaceAll('{FY}', fy)
    .replaceAll('{DEV}', deviceCode)
    .replaceAll('{SEQ}', String(seq).padStart(cfg.seqPadding, '0'));
  // GST rule 46: max 16 chars, only alphanumerics, '/' and '-'.
  return out;
}

export function validateInvoiceNumberFormat(n: string): string | null {
  if (n.length === 0) return 'Invoice number is required';
  if (n.length > 16) return 'GST rules allow at most 16 characters in an invoice number';
  if (!/^[A-Za-z0-9/-]+$/.test(n)) return 'Only letters, digits, "/" and "-" are allowed';
  return null;
}

