import { roundDiv, type Paise, type QtyMilli, type RateBp } from './money';
import { splitGstRate, type SupplyType } from './gst';
import type { TaxCategory } from './invoiceCalc';

/**
 * Purchase (supplier bill) maths. Uses the same building blocks as the sales engine
 * (`roundDiv`, `splitGstRate`) so there is one set of GST rules, but purchases differ in two ways:
 *  - discounts are entered per line (as printed on the supplier's bill), and
 *  - every line carries an Input Tax Credit (ITC) classification.
 *
 * GST paid to a supplier is NOT automatically claimable. Each line is classified:
 *   eligible       - may be claimed (subject to GST rules and supplier-return matching)
 *   ineligible     - cannot be claimed (reason recorded)
 *   pending        - not yet verified with the accountant / supplier filing
 *   not_applicable - no ITC concept (no tax charged, unregistered or composition supplier)
 */

export type ItcStatus = 'eligible' | 'ineligible' | 'pending' | 'not_applicable';
export const ITC_STATUSES: ItcStatus[] = ['eligible', 'ineligible', 'pending', 'not_applicable'];
export const ITC_LABELS: Record<ItcStatus, string> = {
  eligible: 'Eligible', ineligible: 'Ineligible', pending: 'Pending verification', not_applicable: 'Not applicable',
};

export type SupplierRegistration = 'registered' | 'composition' | 'unregistered';

export interface PurchaseLineInput {
  quantityMilli: QtyMilli;
  ratePaise: Paise;
  /** Discount for this line, as printed on the supplier's bill (paise). */
  discountPaise?: Paise;
  gstRateBp: RateBp;
  taxCategory?: TaxCategory;
  itcStatus?: ItcStatus;
}

export interface PurchaseCalcInput {
  lines: PurchaseLineInput[];
  supply: SupplyType;
  /** Freight / loading etc. billed by the supplier, not taxed here (enter taxable freight as its own line). */
  otherChargesPaise?: Paise;
  /** Round-off exactly as printed on the supplier's bill (can be negative). We never invent one. */
  roundOffPaise?: Paise;
}

export interface PurchaseLineResult {
  grossPaise: Paise;
  discountPaise: Paise;
  taxablePaise: Paise;
  cgstBp: RateBp; sgstBp: RateBp; igstBp: RateBp;
  cgstPaise: Paise; sgstPaise: Paise; igstPaise: Paise;
  taxPaise: Paise;
  totalPaise: Paise;
  itcStatus: ItcStatus;
}

export interface TaxHeads { cgstPaise: Paise; sgstPaise: Paise; igstPaise: Paise; totalPaise: Paise }

export interface PurchaseTotals {
  grossPaise: Paise;
  discountPaise: Paise;
  taxablePaise: Paise;
  cgstPaise: Paise; sgstPaise: Paise; igstPaise: Paise;
  totalTaxPaise: Paise;
  otherChargesPaise: Paise;
  roundOffPaise: Paise;
  grandTotalPaise: Paise;
}

export interface PurchaseCalcResult {
  lines: PurchaseLineResult[];
  totals: PurchaseTotals;
  /** GST paid on the bill, split by ITC classification. Eligible + ineligible + pending + not_applicable = total tax. */
  itc: Record<ItcStatus, TaxHeads>;
}

const emptyHeads = (): TaxHeads => ({ cgstPaise: 0, sgstPaise: 0, igstPaise: 0, totalPaise: 0 });

export function calculatePurchase(input: PurchaseCalcInput): PurchaseCalcResult {
  const other = input.otherChargesPaise ?? 0;
  if (other < 0) throw new Error('Other charges cannot be negative');

  const itc: Record<ItcStatus, TaxHeads> = { eligible: emptyHeads(), ineligible: emptyHeads(), pending: emptyHeads(), not_applicable: emptyHeads() };

  const lines = input.lines.map((l, n): PurchaseLineResult => {
    if (l.quantityMilli < 0 || l.ratePaise < 0) throw new Error(`Line ${n + 1}: quantity and rate cannot be negative`);
    const gross = roundDiv(l.quantityMilli * l.ratePaise, 1000);
    const discount = l.discountPaise ?? 0;
    if (discount < 0) throw new Error(`Line ${n + 1}: discount cannot be negative`);
    if (discount > gross) throw new Error(`Line ${n + 1}: discount cannot exceed the line value`);
    const taxable = gross - discount;
    const category = l.taxCategory ?? 'taxable';
    const rate = category === 'taxable' ? l.gstRateBp : 0;
    const { cgstBp, sgstBp, igstBp } = splitGstRate(rate, input.supply);
    const cgst = roundDiv(taxable * cgstBp, 10000);
    const sgst = roundDiv(taxable * sgstBp, 10000);
    const igst = roundDiv(taxable * igstBp, 10000);
    const tax = cgst + sgst + igst;
    // Never assume: a line with tax and no explicit choice is "pending verification".
    const status: ItcStatus = tax === 0 ? 'not_applicable' : (l.itcStatus && l.itcStatus !== 'not_applicable' ? l.itcStatus : 'pending');
    const bucket = itc[status];
    bucket.cgstPaise += cgst; bucket.sgstPaise += sgst; bucket.igstPaise += igst; bucket.totalPaise += tax;
    return {
      grossPaise: gross, discountPaise: discount, taxablePaise: taxable, cgstBp, sgstBp, igstBp,
      cgstPaise: cgst, sgstPaise: sgst, igstPaise: igst, taxPaise: tax, totalPaise: taxable + tax, itcStatus: status,
    };
  });

  const sum = (f: (l: PurchaseLineResult) => number) => lines.reduce((a, l) => a + f(l), 0);
  const roundOff = input.roundOffPaise ?? 0;
  const taxable = sum((l) => l.taxablePaise);
  const cgst = sum((l) => l.cgstPaise), sgst = sum((l) => l.sgstPaise), igst = sum((l) => l.igstPaise);
  const grand = taxable + cgst + sgst + igst + other + roundOff;
  if (grand < 0) throw new Error('The bill total cannot be negative');
  return {
    lines, itc,
    totals: {
      grossPaise: sum((l) => l.grossPaise), discountPaise: sum((l) => l.discountPaise), taxablePaise: taxable,
      cgstPaise: cgst, sgstPaise: sgst, igstPaise: igst, totalTaxPaise: cgst + sgst + igst,
      otherChargesPaise: other, roundOffPaise: roundOff, grandTotalPaise: grand,
    },
  };
}

/**
 * Tax of a returned quantity, taken proportionally from the ORIGINAL purchase line so a return
 * always reverses exactly what was charged. Returns `null` quantity errors as exceptions.
 */
export function proportionalReturn(line: { quantityMilli: QtyMilli; taxablePaise: Paise; cgstBp: RateBp; sgstBp: RateBp; igstBp: RateBp; itcStatus: ItcStatus }, returnQtyMilli: QtyMilli, alreadyReturnedMilli = 0) {
  if (returnQtyMilli <= 0) throw new Error('Return quantity must be greater than zero');
  if (returnQtyMilli + alreadyReturnedMilli > line.quantityMilli) throw new Error('Cannot return more than was purchased');
  // Cumulative allocation: the taxable value returned so far is always round(total x qty / purchased), so several partial
  // returns add up to exactly the original line and never drift by a paisa.
  const upTo = (q: number) => roundDiv(line.taxablePaise * q, line.quantityMilli);
  const taxable = upTo(alreadyReturnedMilli + returnQtyMilli) - upTo(alreadyReturnedMilli);
  const cgst = roundDiv(taxable * line.cgstBp, 10000);
  const sgst = roundDiv(taxable * line.sgstBp, 10000);
  const igst = roundDiv(taxable * line.igstBp, 10000);
  return { taxablePaise: taxable, cgstPaise: cgst, sgstPaise: sgst, igstPaise: igst, taxPaise: cgst + sgst + igst, totalPaise: taxable + cgst + sgst + igst };
}

export type PurchasePaymentStatus = 'unpaid' | 'partial' | 'paid' | 'overdue';

/** Payable on a bill = bill total - payments made - returns/credit notes. Never changes the bill total itself. */
export function purchaseOutstanding(grandTotalPaise: Paise, paidPaise: Paise, returnedPaise = 0): Paise {
  return grandTotalPaise - paidPaise - returnedPaise;
}

export function purchasePaymentStatus(grandTotalPaise: Paise, paidPaise: Paise, returnedPaise: Paise, dueDate: string | null | undefined, today: string): { outstandingPaise: Paise; status: PurchasePaymentStatus; overpaidPaise: Paise } {
  const out = purchaseOutstanding(grandTotalPaise, paidPaise, returnedPaise);
  if (out <= 0) return { outstandingPaise: 0, status: 'paid', overpaidPaise: -out };
  if (dueDate && dueDate < today) return { outstandingPaise: out, status: 'overdue', overpaidPaise: 0 };
  return { outstandingPaise: out, status: paidPaise > 0 ? 'partial' : 'unpaid', overpaidPaise: 0 };
}
