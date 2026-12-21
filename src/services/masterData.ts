import { getRow, saveRow, softDeleteRow, type Plain, type StoreEnv } from '@/db/rowStore';
import { parsePercentToBp, parseQtyToMilli, parseRupeesToPaise } from '@/domain/money';
import { stateCodeFromGstin, GST_STATE_CODES } from '@/domain/gst';
import type { CompanyForm, CustomerForm, ExpenseForm, ProductForm } from '@/validation/schemas';

const nz = (s?: string | null) => (s && s.trim() ? s.trim() : null);

export async function saveCustomer(env: StoreEnv, v: CustomerForm, id?: string): Promise<Plain> {
  const idNumber = nz(v.id_number)?.toUpperCase() ?? null;
  let stateCode = nz(v.state_code);
  if (!stateCode && v.id_type === 'gstin' && idNumber) stateCode = stateCodeFromGstin(idNumber);
  return saveRow(env, 'customers', {
    id, name: v.name.trim(), id_type: v.id_type, id_number: v.id_type === 'none' ? null : idNumber,
    address: nz(v.address), state: nz(v.state) ?? (stateCode ? GST_STATE_CODES[stateCode] ?? null : null), state_code: stateCode,
    pin_code: nz(v.pin_code), phone: nz(v.phone), email: nz(v.email), notes: nz(v.notes), archived: false,
  });
}

export const archiveCustomer = (env: StoreEnv, id: string, archived: boolean) => saveRow(env, 'customers', { id, archived });

export async function saveProduct(env: StoreEnv, v: ProductForm, id?: string): Promise<Plain> {
  return saveRow(env, 'products', {
    id, name: v.name.trim(), description: nz(v.description), hsn: nz(v.hsn), uom: v.uom.trim(),
    default_rate_paise: parseRupeesToPaise(v.default_rate || '0') ?? 0,
    gst_rate_bp: v.tax_category === 'taxable' ? parsePercentToBp(v.gst_rate) ?? 0 : 0,
    tax_category: v.tax_category, is_active: v.is_active, track_inventory: v.track_inventory,
  });
}
export const deleteProduct = (env: StoreEnv, id: string) => softDeleteRow(env, 'products', id);

export async function saveCompany(env: StoreEnv, id: string, v: CompanyForm, images?: { logo_data?: string | null; signature_data?: string | null }): Promise<Plain> {
  const gst = nz(v.default_gst_rate);
  return saveRow(env, 'companies', {
    id, name: v.name.trim(), owner_name: nz(v.owner_name), tagline: nz(v.tagline), gstin: nz(v.gstin)?.toUpperCase() ?? null, pan: nz(v.pan)?.toUpperCase() ?? null,
    address_line: nz(v.address_line), village: nz(v.village), city: nz(v.city), district: nz(v.district), state: nz(v.state), state_code: nz(v.state_code),
    pin_code: nz(v.pin_code), country: nz(v.country), phone: nz(v.phone), alt_phone: nz(v.alt_phone), email: nz(v.email), website: nz(v.website),
    bank_name: nz(v.bank_name), bank_branch: nz(v.bank_branch), bank_account_holder: nz(v.bank_account_holder), bank_account_number: nz(v.bank_account_number),
    bank_ifsc: nz(v.bank_ifsc)?.toUpperCase() ?? null, bank_account_type: nz(v.bank_account_type),
    default_payment_type: v.default_payment_type, default_uom: nz(v.default_uom),
    default_gst_rate_bp: gst ? parsePercentToBp(gst) : null, invoice_footer: nz(v.invoice_footer), terms: nz(v.terms),
    payment_instructions: nz(v.payment_instructions), inventory_enabled: v.inventory_enabled,
    ...(images ?? {}),
  });
}

export async function saveExpense(env: StoreEnv, v: ExpenseForm, id?: string): Promise<Plain> {
  return saveRow(env, 'expenses', {
    id, category: v.category.trim(), description: nz(v.description), amount_paise: parseRupeesToPaise(v.amount) ?? 0, expense_date: v.expense_date,
    payment_method: nz(v.payment_method), vendor: nz(v.vendor), reference: nz(v.reference), notes: nz(v.notes),
  });
}
export const deleteExpense = (env: StoreEnv, id: string) => softDeleteRow(env, 'expenses', id);

export type ManualStockType = 'opening' | 'production' | 'adjustment' | 'consumption';

/** Manual stock-ledger entry. Quantities are entered as positive numbers; consumption is stored as a reduction. */
export async function addStockMovement(env: StoreEnv, p: { productId: string; type: ManualStockType; quantity: string; date: string; notes?: string }) {
  const q = parseQtyToMilli(p.quantity);
  if (q === null || q === 0) throw new Error('Enter a valid quantity');
  if (p.type !== 'adjustment' && q < 0) throw new Error('Enter a positive quantity. Use an adjustment to reduce stock.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date)) throw new Error('Pick a valid date');
  const signed = p.type === 'consumption' ? -q : q;
  return env.db.transaction(async () => {
    const prod = await getRow(env.db, 'products', p.productId);
    if (!prod || prod.deleted_at) throw new Error('Product not found');
    // Recording stock for a product means "track it": invoices will now deduct from it automatically.
    if (!prod.track_inventory) await saveRow(env, 'products', { id: p.productId, track_inventory: true }, { inTx: true });
    return saveRow(env, 'stock_movements', { product_id: p.productId, movement_type: p.type, quantity_milli: signed, movement_date: p.date, notes: nz(p.notes) }, { inTx: true });
  });
}

const MANUAL_STOCK_TYPES = ['opening', 'production', 'adjustment', 'consumption'];

/** Undo a manual stock entry (soft delete). Sale / purchase movements are controlled by their documents. */
export async function voidStockMovement(env: StoreEnv, id: string): Promise<true> {
  const m = await getRow(env.db, 'stock_movements', id);
  if (!m || m.deleted_at) throw new Error('Stock entry not found');
  if (!MANUAL_STOCK_TYPES.includes(String(m.movement_type))) throw new Error('This entry comes from an invoice or purchase. Cancel that document instead.');
  await saveRow(env, 'stock_movements', { id, deleted_at: env.clock.now() });
  return true;
}

export const EXPENSE_CATEGORIES = ['Raw materials', 'Transportation', 'Electricity', 'Labour', 'Machinery maintenance', 'Factory expenses', 'Other expenses'];
