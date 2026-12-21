import { localDateIso } from './localDate';
import { roundDiv, type Paise, type QtyMilli, type RateBp } from './money';
import { splitGstRate, type SupplyType } from './gst';

/**
 * THE single calculation engine. The invoice form, dashboard, PDF, Excel and reports
 * all consume the result of `calculateInvoice` — never re-derive totals elsewhere.
 */

export type TaxCategory = 'taxable' | 'zero_rated' | 'exempt';

export interface LineInput {
  quantityMilli: QtyMilli;
  ratePaise: Paise;
  /** Combined GST rate in basis points (18% = 1800). Ignored (treated 0) for zero_rated/exempt. */
  gstRateBp: RateBp;
  taxCategory?: TaxCategory;
  /**
   * Optional manual CGST / SGST rates (basis points) for same-state supplies. When either is given the
   * other defaults to the remainder of `gstRateBp`; when both are given the line's tax rate is their sum.
   * Ignored for inter-state (IGST) supplies and for zero-rated / exempt lines.
   */
  cgstBpOverride?: RateBp | null;
  sgstBpOverride?: RateBp | null;
}

export interface InvoiceCalcInput {
  lines: LineInput[];
  supply: SupplyType;
  /** Invoice-level discount, reduces taxable value pro-rata across lines (GST-compliant). */
  discountPaise?: Paise;
  /** Non-taxable other charges (freight etc.) added after tax. */
  otherChargesPaise?: Paise;
  /** Round grand total to the nearest rupee. Default true. */
  roundToRupee?: boolean;
}

export interface LineResult {
  grossPaise: Paise;
  discountPaise: Paise;
  taxablePaise: Paise;
  cgstBp: RateBp;
  sgstBp: RateBp;
  igstBp: RateBp;
  cgstPaise: Paise;
  sgstPaise: Paise;
  igstPaise: Paise;
  taxPaise: Paise;
  totalPaise: Paise;
}

export interface TaxRateSummary {
  gstRateBp: RateBp;
  taxablePaise: Paise;
  cgstPaise: Paise;
  sgstPaise: Paise;
  igstPaise: Paise;
}

export interface InvoiceTotals {
  totalQuantityMilli: QtyMilli;
  grossPaise: Paise;
  discountPaise: Paise;
  taxablePaise: Paise;
  cgstPaise: Paise;
  sgstPaise: Paise;
  igstPaise: Paise;
  totalTaxPaise: Paise;
  otherChargesPaise: Paise;
  roundOffPaise: Paise;
  grandTotalPaise: Paise;
}

export interface InvoiceCalcResult {
  lines: LineResult[];
  totals: InvoiceTotals;
  taxSummary: TaxRateSummary[];
}

/** Largest-remainder allocation so the parts sum EXACTLY to `total`. */
export function allocateProRata(total: Paise, weights: number[]): Paise[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (total === 0 || sum === 0) return weights.map(() => 0);
  const exact = weights.map((w) => (total * w) / sum);
  const base = exact.map((e) => Math.floor(e));
  let remainder = total - base.reduce((a, b) => a + b, 0);
  const order = exact
    .map((e, i) => ({ i, frac: e - Math.floor(e) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (remainder <= 0) break;
    base[i]! += 1;
    remainder -= 1;
  }
  return base;
}

/** Default split, or the user's manual CGST/SGST rates for a same-state taxable line. */
function splitLineRate(l: LineInput, rate: RateBp, category: TaxCategory, supply: SupplyType) {
  const hasC = l.cgstBpOverride != null;
  const hasS = l.sgstBpOverride != null;
  if (supply !== 'intra' || category !== 'taxable' || (!hasC && !hasS)) return splitGstRate(rate, supply);
  const c = hasC ? l.cgstBpOverride! : Math.max(rate - l.sgstBpOverride!, 0);
  const sg = hasS ? l.sgstBpOverride! : Math.max(rate - c, 0);
  if (!Number.isInteger(c) || !Number.isInteger(sg) || c < 0 || sg < 0 || c + sg > 10000) throw new Error(`Invalid CGST/SGST rate: ${c}/${sg}`);
  return { cgstBp: c, sgstBp: sg, igstBp: 0 };
}

export function calculateInvoice(input: InvoiceCalcInput): InvoiceCalcResult {
  const discount = input.discountPaise ?? 0;
  const other = input.otherChargesPaise ?? 0;
  if (discount < 0 || other < 0) throw new Error('Discount and charges cannot be negative');

  const grosses = input.lines.map((l) => {
    if (l.quantityMilli < 0 || l.ratePaise < 0) throw new Error('Quantity and rate cannot be negative');
    return roundDiv(l.quantityMilli * l.ratePaise, 1000);
  });
  const grossTotal = grosses.reduce((a, b) => a + b, 0);
  if (discount > grossTotal) throw new Error('Discount cannot exceed the invoice value');
  const discounts = allocateProRata(discount, grosses);

  const lines: LineResult[] = input.lines.map((l, i) => {
    const taxable = grosses[i]! - discounts[i]!;
    const category = l.taxCategory ?? 'taxable';
    const rate = category === 'taxable' ? l.gstRateBp : 0;
    const { cgstBp, sgstBp, igstBp } = splitLineRate(l, rate, category, input.supply);
    const cgst = roundDiv(taxable * cgstBp, 10000);
    const sgst = roundDiv(taxable * sgstBp, 10000);
    const igst = roundDiv(taxable * igstBp, 10000);
    const tax = cgst + sgst + igst;
    return {
      grossPaise: grosses[i]!,
      discountPaise: discounts[i]!,
      taxablePaise: taxable,
      cgstBp, sgstBp, igstBp,
      cgstPaise: cgst, sgstPaise: sgst, igstPaise: igst,
      taxPaise: tax,
      totalPaise: taxable + tax,
    };
  });

  const sum = (f: (l: LineResult) => number) => lines.reduce((a, l) => a + f(l), 0);
  const taxable = sum((l) => l.taxablePaise);
  const cgst = sum((l) => l.cgstPaise);
  const sgst = sum((l) => l.sgstPaise);
  const igst = sum((l) => l.igstPaise);
  const preRound = taxable + cgst + sgst + igst + other;
  const roundToRupee = input.roundToRupee ?? true;
  const grand = roundToRupee ? roundDiv(preRound, 100) * 100 : preRound;

  const byRate = new Map<RateBp, TaxRateSummary>();
  lines.forEach((l, i) => {
    const rate = l.cgstBp + l.sgstBp + l.igstBp;
    void i;
    const row = byRate.get(rate) ?? { gstRateBp: rate, taxablePaise: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 0 };
    row.taxablePaise += l.taxablePaise;
    row.cgstPaise += l.cgstPaise;
    row.sgstPaise += l.sgstPaise;
    row.igstPaise += l.igstPaise;
    byRate.set(rate, row);
  });

  return {
    lines,
    totals: {
      totalQuantityMilli: input.lines.reduce((a, l) => a + l.quantityMilli, 0),
      grossPaise: grossTotal,
      discountPaise: discount,
      taxablePaise: taxable,
      cgstPaise: cgst,
      sgstPaise: sgst,
      igstPaise: igst,
      totalTaxPaise: cgst + sgst + igst,
      otherChargesPaise: other,
      roundOffPaise: grand - preRound,
      grandTotalPaise: grand,
    },
    taxSummary: [...byRate.values()].sort((a, b) => a.gstRateBp - b.gstRateBp),
  };
}

export type PaymentStatus = 'unpaid' | 'partial' | 'paid' | 'overdue';

/** Outstanding = grand total − payments. Never mutates invoice totals. */
export function computePaymentStatus(
  grandTotalPaise: Paise,
  paidPaise: Paise,
  dueDate?: string | null,
  today: string = localDateIso(),
): { outstandingPaise: Paise; status: PaymentStatus } {
  const outstanding = grandTotalPaise - paidPaise;
  if (outstanding <= 0) return { outstandingPaise: Math.max(outstanding, 0), status: 'paid' };
  if (dueDate && dueDate < today) return { outstandingPaise: outstanding, status: 'overdue' };
  return { outstandingPaise: outstanding, status: paidPaise > 0 ? 'partial' : 'unpaid' };
}
