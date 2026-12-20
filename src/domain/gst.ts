import type { RateBp } from './money';

export type SupplyType = 'intra' | 'inter';

export const GST_STATE_CODES: Record<string, string> = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh',
  '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur',
  '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal',
  '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
  '35': 'Andaman & Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
  '97': 'Other Territory',
};

/**
 * Place-of-supply rule for goods: same state => CGST+SGST, otherwise IGST.
 * If the buyer's state is unknown we default to intra-state (the factory's own state)
 * and the UI must make that visible to the user.
 */
export function determineSupplyType(supplierStateCode: string, buyerStateCode?: string | null): SupplyType {
  if (!buyerStateCode) return 'intra';
  return supplierStateCode.trim() === buyerStateCode.trim() ? 'intra' : 'inter';
}

export interface GstSplit {
  cgstBp: RateBp;
  sgstBp: RateBp;
  igstBp: RateBp;
}

/**
 * Derives the tax-head rates from one GST rate. By construction CGST/SGST and IGST can
 * never both be non-zero for one supply.
 */
export function splitGstRate(gstRateBp: RateBp, supply: SupplyType): GstSplit {
  if (!Number.isInteger(gstRateBp) || gstRateBp < 0 || gstRateBp > 10000) {
    throw new Error(`Invalid GST rate: ${gstRateBp}`);
  }
  if (supply === 'inter') return { cgstBp: 0, sgstBp: 0, igstBp: gstRateBp };
  const cgstBp = Math.floor(gstRateBp / 2);
  return { cgstBp, sgstBp: gstRateBp - cgstBp, igstBp: 0 };
}

const GSTIN_RE = /^(\d{2})([A-Z]{5}\d{4}[A-Z])([1-9A-Z])Z([0-9A-Z])$/;
const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function gstinChecksum(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = GSTIN_CHARS.indexOf(first14[i]!);
    const prod = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(prod / 36) + (prod % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36]!;
}

/** Format + state-code + checksum validation. */
export function validateGstin(raw: string): { valid: boolean; reason?: string } {
  const g = raw.trim().toUpperCase();
  const m = GSTIN_RE.exec(g);
  if (!m) return { valid: false, reason: 'GSTIN must be 15 characters in the standard format' };
  if (!GST_STATE_CODES[m[1]!]) return { valid: false, reason: 'Unknown state code in GSTIN' };
  if (gstinChecksum(g.slice(0, 14)) !== g[14]) return { valid: false, reason: 'GSTIN checksum is invalid' };
  return { valid: true };
}

export const stateCodeFromGstin = (gstin: string): string | null => {
  const g = gstin.trim().toUpperCase();
  return /^\d{2}/.test(g) && GST_STATE_CODES[g.slice(0, 2)] ? g.slice(0, 2) : null;
};

export function validateAadhaar(raw: string): boolean {
  const a = raw.replace(/\s/g, '');
  return /^[2-9]\d{11}$/.test(a);
}
