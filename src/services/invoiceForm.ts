import { parsePercentToBp, parseQtyToMilli, parseRupeesToPaise, paiseToDecimal, milliToDecimal, bpToPercent } from '@/domain/money';
import { calculateInvoice, type InvoiceCalcResult } from '@/domain/invoiceCalc';
import { determineSupplyType, stateCodeFromGstin } from '@/domain/gst';
import type { InvoiceFull, InvoiceInput, ItemInput } from './invoiceService';
import type { InvoiceFormValues, ItemForm } from '@/validation/schemas';
import type { Plain } from '@/db/rowStore';
import { amountInWords } from '@/domain/amountInWords';
import { financialYearOf } from '@/domain/invoiceNumber';

/** Converts the string-based form into the typed service input (decimal-safe). */
export function formToInput(v: InvoiceFormValues, companyId: string, id?: string): InvoiceInput {
  return {
    id, companyId, customerId: v.customerId, buyerName: v.buyerName, buyerAddress: v.buyerAddress || undefined, buyerIdType: v.buyerIdType,
    buyerIdNumber: v.buyerIdNumber || undefined, buyerState: v.buyerState || undefined, buyerStateCode: v.buyerStateCode || undefined,
    buyerPhone: v.buyerPhone || undefined, buyerEmail: v.buyerEmail || undefined, buyerPinCode: v.buyerPinCode || undefined,
    invoiceDate: v.invoiceDate, dueDate: v.dueDate || null, paymentType: v.paymentType, challanNo: v.challanNo || undefined,
    ewayBillNo: v.ewayBillNo || undefined, reverseCharge: v.reverseCharge, items: v.items.map(itemToInput),
    discountPaise: parseRupeesToPaise(v.discount || '0') ?? 0, otherChargesPaise: parseRupeesToPaise(v.otherCharges || '0') ?? 0,
    otherChargesLabel: v.otherChargesLabel || undefined, notes: v.notes || undefined,
  };
}

export function itemToInput(it: ItemForm): ItemInput {
  return {
    id: it.key.startsWith('new-') ? undefined : it.key, productId: it.productId, name: it.name, description: it.description || undefined, hsn: it.hsn || undefined, uom: it.uom,
    quantityMilli: parseQtyToMilli(it.quantity) ?? 0, ratePaise: parseRupeesToPaise(it.rate || '0') ?? 0, taxCategory: it.tax_category,
    gstRateBp: it.tax_category === 'taxable' ? parsePercentToBp(it.gst_rate || '0') ?? 0 : 0,
  };
}

/** Live calculation while typing. Invalid/partial rows count as zero rather than throwing. */
export function liveCalc(items: ItemForm[], discount: string, other: string, companyStateCode: string, buyerStateCode: string, buyerGstin: string): InvoiceCalcResult & { supply: 'intra' | 'inter'; warnings: string[] } {
  const code = buyerStateCode || stateCodeFromGstin(buyerGstin) || '';
  const supply = determineSupplyType(companyStateCode, code);
  const lines = items.map((it) => {
    const x = itemToInput(it);
    return { quantityMilli: Math.max(x.quantityMilli, 0), ratePaise: Math.max(x.ratePaise, 0), gstRateBp: Math.min(Math.max(x.gstRateBp, 0), 10000), taxCategory: x.taxCategory };
  });
  const gross = lines.reduce((a, l) => a + Math.round((l.quantityMilli * l.ratePaise) / 1000), 0);
  const warnings: string[] = [];
  let disc = Math.max(parseRupeesToPaise(discount || '0') ?? 0, 0);
  if (disc > gross) { warnings.push('Discount is more than the invoice value'); disc = 0; }
  const calc = calculateInvoice({ supply, lines, discountPaise: disc, otherChargesPaise: Math.max(parseRupeesToPaise(other || '0') ?? 0, 0) });
  if (!code) warnings.push('Buyer state is not set: treated as same state (CGST + SGST).');
  return { ...calc, supply, warnings };
}

/** Builds the (unsaved) InvoiceFull used for the on-screen preview of the exact PDF layout. */
export function previewFull(i: InvoiceInput, company: Plain, invoiceNumber: string): InvoiceFull {
  const code = i.buyerStateCode || (i.buyerIdType === 'gstin' && i.buyerIdNumber ? stateCodeFromGstin(i.buyerIdNumber) : null);
  const supply = determineSupplyType(String(company.state_code ?? '08'), code);
  const calc = calculateInvoice({
    supply, discountPaise: i.discountPaise ?? 0, otherChargesPaise: i.otherChargesPaise ?? 0,
    lines: i.items.map((it) => ({ quantityMilli: it.quantityMilli, ratePaise: it.ratePaise, gstRateBp: it.gstRateBp, taxCategory: it.taxCategory })),
  });
  const { logo_data, signature_data, ...snap } = company;
  void logo_data; void signature_data;
  const t = calc.totals;
  return {
    invoice: {
      invoice_number: invoiceNumber, invoice_date: i.invoiceDate, fiscal_year: financialYearOf(i.invoiceDate), status: 'issued', payment_type: i.paymentType,
      supply_type: supply, challan_no: i.challanNo ?? null, eway_bill_no: i.ewayBillNo ?? null, reverse_charge: !!i.reverseCharge,
      buyer_name: i.buyerName, buyer_address: i.buyerAddress ?? null, buyer_id_type: i.buyerIdType, buyer_id_number: i.buyerIdNumber ?? null,
      buyer_state: i.buyerState ?? null, buyer_state_code: code, buyer_phone: i.buyerPhone ?? null, buyer_pin_code: i.buyerPinCode ?? null,
      company_snapshot: snap, taxable_paise: t.taxablePaise, discount_paise: t.discountPaise, cgst_paise: t.cgstPaise, sgst_paise: t.sgstPaise,
      igst_paise: t.igstPaise, other_charges_paise: t.otherChargesPaise, other_charges_label: i.otherChargesLabel ?? null, round_off_paise: t.roundOffPaise,
      grand_total_paise: t.grandTotalPaise, amount_in_words: amountInWords(t.grandTotalPaise),
    },
    items: i.items.map((it, n) => {
      const l = calc.lines[n]!;
      return { name: it.name, description: it.description ?? null, hsn: it.hsn ?? null, uom: it.uom, quantity_milli: it.quantityMilli, rate_paise: it.ratePaise,
        tax_category: it.taxCategory, taxable_paise: l.taxablePaise, cgst_paise: l.cgstPaise, sgst_paise: l.sgstPaise, igst_paise: l.igstPaise, line_total_paise: l.totalPaise };
    }),
    taxSummary: calc.taxSummary.map((s) => ({ gst_rate_bp: s.gstRateBp, taxable_paise: s.taxablePaise, cgst_paise: s.cgstPaise, sgst_paise: s.sgstPaise, igst_paise: s.igstPaise })),
    payments: [], paidPaise: 0, outstandingPaise: t.grandTotalPaise, paymentStatus: 'unpaid',
  };
}

/** Saved invoice -> form values (editing a draft). */
export function fullToForm(f: InvoiceFull): InvoiceFormValues {
  const i = f.invoice;
  const s = (x: unknown) => (x == null ? '' : String(x));
  return {
    customerId: (i.customer_id as string) ?? null, buyerName: s(i.buyer_name), buyerAddress: s(i.buyer_address), buyerIdType: i.buyer_id_type as InvoiceFormValues['buyerIdType'],
    buyerIdNumber: s(i.buyer_id_number), buyerState: s(i.buyer_state), buyerStateCode: s(i.buyer_state_code), buyerPhone: s(i.buyer_phone), buyerEmail: s(i.buyer_email), buyerPinCode: s(i.buyer_pin_code),
    invoiceDate: s(i.invoice_date), dueDate: s(i.due_date), paymentType: i.payment_type as 'cash' | 'credit', challanNo: s(i.challan_no), ewayBillNo: s(i.eway_bill_no),
    reverseCharge: !!i.reverse_charge, discount: i.discount_paise ? paiseToDecimal(i.discount_paise as number) : '', otherCharges: i.other_charges_paise ? paiseToDecimal(i.other_charges_paise as number) : '',
    otherChargesLabel: s(i.other_charges_label), notes: s(i.notes),
    items: f.items.map((it) => ({
      key: it.id as string, productId: (it.product_id as string) ?? null, name: s(it.name), description: s(it.description), hsn: s(it.hsn), uom: s(it.uom),
      quantity: milliToDecimal(it.quantity_milli as number), rate: paiseToDecimal(it.rate_paise as number), tax_category: it.tax_category as ItemForm['tax_category'], gst_rate: bpToPercent(it.gst_rate_bp as number),
    })),
  };
}
