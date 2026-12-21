import { z } from 'zod';
import { validateAadhaar, validateGstin, GST_STATE_CODES } from '@/domain/gst';
import { parsePercentToBp, parseQtyToMilli, parseRupeesToPaise } from '@/domain/money';

/** Form schemas. All numeric inputs are strings in the UI and parsed with decimal-safe helpers. */

const optional = z.string().trim().optional().or(z.literal(''));
const phone = optional.refine((v) => !v || /^[+\d][\d\s-]{6,17}$/.test(v), 'Enter a valid phone number');
const email = optional.refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter a valid email');
const pin = optional.refine((v) => !v || /^\d{6}$/.test(v), 'PIN code must be 6 digits');
const stateCode = optional.refine((v) => !v || !!GST_STATE_CODES[v], 'Unknown GST state code (e.g. 08)');
const money = (label: string, required = true) =>
  z.string().trim().refine((v) => (v === '' ? !required : parseRupeesToPaise(v) !== null && parseRupeesToPaise(v)! >= 0), `Enter a valid ${label}`);
const percent = z.string().trim().refine((v) => { const p = parsePercentToBp(v); return p !== null && p >= 0 && p <= 10000; }, 'Enter a rate between 0 and 100');

export const idTypes = ['none', 'gstin', 'aadhaar'] as const;

export const customerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  id_type: z.enum(idTypes),
  id_number: optional,
  address: optional, state: optional, state_code: stateCode, pin_code: pin, phone, email, notes: optional,
}).superRefine((v, ctx) => {
  const n = (v.id_number ?? '').trim();
  if (v.id_type === 'gstin') {
    if (!n) ctx.addIssue({ code: 'custom', path: ['id_number'], message: 'Enter the GSTIN or choose "No ID"' });
    else { const r = validateGstin(n); if (!r.valid) ctx.addIssue({ code: 'custom', path: ['id_number'], message: r.reason ?? 'Invalid GSTIN' }); }
  }
  if (v.id_type === 'aadhaar') {
    if (!n) ctx.addIssue({ code: 'custom', path: ['id_number'], message: 'Enter the Aadhaar number or choose "No ID"' });
    else if (!validateAadhaar(n)) ctx.addIssue({ code: 'custom', path: ['id_number'], message: 'Aadhaar must be 12 digits' });
  }
});
export type CustomerForm = z.infer<typeof customerSchema>;

export const productSchema = z.object({
  name: z.string().trim().min(1, 'Product name is required'),
  description: optional,
  hsn: optional.refine((v) => !v || /^\d{4,8}$/.test(v), 'HSN must be 4 to 8 digits'),
  uom: z.string().trim().min(1, 'Unit is required'),
  default_rate: money('rate'),
  gst_rate: percent,
  tax_category: z.enum(['taxable', 'zero_rated', 'exempt']),
  is_active: z.boolean(),
  track_inventory: z.boolean(),
});
export type ProductForm = z.infer<typeof productSchema>;

export const paymentSchema = z.object({
  amount: money('amount').refine((v) => (parseRupeesToPaise(v) ?? 0) > 0, 'Amount must be greater than zero'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date'),
  method: z.string().min(1, 'Choose a method'),
  reference: optional, notes: optional,
});
export type PaymentForm = z.infer<typeof paymentSchema>;

export const expenseSchema = z.object({
  category: z.string().trim().min(1, 'Choose a category'),
  description: optional,
  amount: money('amount').refine((v) => (parseRupeesToPaise(v) ?? 0) > 0, 'Amount must be greater than zero'),
  expense_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date'),
  payment_method: optional, vendor: optional, reference: optional, notes: optional,
});
export type ExpenseForm = z.infer<typeof expenseSchema>;

export const companySchema = z.object({
  name: z.string().trim().min(1, 'Business name is required'),
  owner_name: optional, tagline: optional,
  gstin: optional.refine((v) => !v || validateGstin(v).valid, 'Invalid GSTIN (check the characters)'),
  pan: optional.refine((v) => !v || /^[A-Z]{5}\d{4}[A-Z]$/i.test(v), 'PAN looks wrong (e.g. ABCDE1234F)'),
  address_line: optional, village: optional, city: optional, district: optional, state: optional,
  state_code: stateCode, pin_code: pin, country: optional, phone, alt_phone: phone, email, website: optional,
  bank_name: optional, bank_branch: optional, bank_account_holder: optional, bank_account_number: optional,
  bank_ifsc: optional.refine((v) => !v || /^[A-Z]{4}0[A-Z0-9]{6}$/i.test(v), 'IFSC looks wrong (e.g. BKID0006667)'),
  bank_account_type: optional,
  default_payment_type: z.enum(['cash', 'credit']),
  default_uom: optional,
  default_gst_rate: optional.refine((v) => !v || (parsePercentToBp(v) ?? -1) >= 0, 'Invalid rate'),
  invoice_footer: optional, terms: optional, payment_instructions: optional,
  inventory_enabled: z.boolean(),
});
export type CompanyForm = z.infer<typeof companySchema>;

export const itemSchema = z.object({
  key: z.string(),
  productId: z.string().nullable(),
  name: z.string().trim().min(1, 'Item name required'),
  description: optional,
  hsn: optional,
  uom: z.string().trim().min(1, 'Unit'),
  quantity: z.string().trim().refine((v) => { const q = parseQtyToMilli(v); return q !== null && q > 0; }, 'Quantity > 0'),
  rate: money('rate'),
  tax_category: z.enum(['taxable', 'zero_rated', 'exempt']),
  gst_rate: z.string().trim().refine((v) => v !== '' && (parsePercentToBp(v) ?? -1) >= 0 && (parsePercentToBp(v) ?? 0) <= 10000, 'Enter GST % (0 if none)'),
  /** Manual CGST / SGST % for same-state supplies. Blank = standard half-and-half split. */
  cgst_rate: optional.refine((v) => !v || ((parsePercentToBp(v) ?? -1) >= 0 && (parsePercentToBp(v) ?? 0) <= 10000), 'Enter a rate between 0 and 100'),
  sgst_rate: optional.refine((v) => !v || ((parsePercentToBp(v) ?? -1) >= 0 && (parsePercentToBp(v) ?? 0) <= 10000), 'Enter a rate between 0 and 100'),
});
export type ItemForm = z.infer<typeof itemSchema>;

export const invoiceFormSchema = z.object({
  customerId: z.string().nullable(),
  buyerName: z.string().trim().min(1, 'Buyer name is required'),
  buyerAddress: optional,
  buyerIdType: z.enum(idTypes),
  buyerIdNumber: optional,
  buyerState: optional,
  buyerStateCode: stateCode,
  buyerPhone: phone, buyerEmail: email, buyerPinCode: pin,
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the invoice date'),
  dueDate: optional,
  paymentType: z.enum(['cash', 'credit']),
  challanNo: optional, ewayBillNo: optional,
  reverseCharge: z.boolean(),
  supplyMode: z.enum(['auto', 'intra', 'inter']).optional(),
  syncInventory: z.boolean().optional(),
  items: z.array(itemSchema).min(1, 'Add at least one item'),
  discount: money('discount', false),
  otherCharges: money('amount', false),
  otherChargesLabel: optional,
  notes: optional,
}).superRefine((v, ctx) => {
  const n = (v.buyerIdNumber ?? '').trim();
  if (v.buyerIdType === 'gstin' && n) { const r = validateGstin(n); if (!r.valid) ctx.addIssue({ code: 'custom', path: ['buyerIdNumber'], message: r.reason ?? 'Invalid GSTIN' }); }
  if (v.buyerIdType === 'aadhaar' && n && !validateAadhaar(n)) ctx.addIssue({ code: 'custom', path: ['buyerIdNumber'], message: 'Aadhaar must be 12 digits' });
  if (v.dueDate && v.dueDate < v.invoiceDate) ctx.addIssue({ code: 'custom', path: ['dueDate'], message: 'Due date is before the invoice date' });
});
export type InvoiceFormValues = z.infer<typeof invoiceFormSchema>;
