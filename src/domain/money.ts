/**
 * Decimal-safe money primitives.
 *
 * All monetary values are INTEGER PAISE. Quantities are INTEGER MILLI-UNITS
 * (1.5 sq ft = 1500). Tax rates are INTEGER BASIS POINTS (2.5% = 250).
 * No floating point is ever used in financial arithmetic.
 */

export type Paise = number;
export type QtyMilli = number;
export type RateBp = number;

/** Integer division rounding half away from zero. */
export function roundDiv(numerator: number, denominator: number): number {
  if (!Number.isInteger(numerator) || !Number.isInteger(denominator) || denominator === 0) {
    throw new Error('roundDiv requires integers and a non-zero denominator');
  }
  const sign = numerator < 0 !== denominator < 0 ? -1 : 1;
  const n = Math.abs(numerator);
  const d = Math.abs(denominator);
  const q = Math.floor(n / d);
  const r = n - q * d;
  return sign * (r * 2 >= d ? q + 1 : q);
}

/** Parse a user-entered decimal string into an integer with `scale` fractional digits. */
export function parseScaled(input: string, scale: number): number | null {
  const s = input.trim().replace(/,/g, '');
  if (!/^-?\d*\.?\d*$/.test(s) || s === '' || s === '.' || s === '-') return null;
  const negative = s.startsWith('-');
  const body = negative ? s.slice(1) : s;
  const [intPart = '0', fracRaw = ''] = body.split('.');
  const frac = fracRaw.padEnd(scale + 1, '0');
  const kept = frac.slice(0, scale);
  let value = Number(intPart || '0') * 10 ** scale + Number(kept || '0');
  // round half up on the first dropped digit
  if (Number(frac[scale] ?? '0') >= 5) value += 1;
  if (!Number.isSafeInteger(value)) return null;
  return negative ? -value : value;
}

export const parseRupeesToPaise = (s: string): Paise | null => parseScaled(s, 2);
export const parseQtyToMilli = (s: string): QtyMilli | null => parseScaled(s, 3);
/** "2.5" (percent) -> 250 bp */
export const parsePercentToBp = (s: string): RateBp | null => parseScaled(s, 2);

function formatScaled(value: number, scale: number, trimZeros = false): string {
  const negative = value < 0;
  const abs = Math.abs(value);
  const factor = 10 ** scale;
  const whole = Math.floor(abs / factor);
  const frac = String(abs - whole * factor).padStart(scale, '0');
  let out = `${whole}.${frac}`;
  if (trimZeros) out = out.replace(/\.?0+$/, '');
  return (negative ? '-' : '') + out;
}

export const paiseToDecimal = (p: Paise): string => formatScaled(p, 2);
export const milliToDecimal = (q: QtyMilli): string => formatScaled(q, 3, true);
export const bpToPercent = (bp: RateBp): string => formatScaled(bp, 2, true);

/** Indian digit grouping: 12,34,567.89 */
export function formatIndianNumber(p: Paise, withDecimals = true): string {
  const negative = p < 0;
  const abs = Math.abs(p);
  const rupees = Math.floor(abs / 100);
  const paise = abs - rupees * 100;
  const digits = String(rupees);
  let grouped: string;
  if (digits.length <= 3) grouped = digits;
  else {
    const last3 = digits.slice(-3);
    const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    grouped = `${rest},${last3}`;
  }
  const dec = withDecimals ? `.${String(paise).padStart(2, '0')}` : '';
  return (negative ? '-' : '') + grouped + dec;
}

export const formatINR = (p: Paise, withDecimals = true): string =>
  `₹${formatIndianNumber(p, withDecimals)}`;
