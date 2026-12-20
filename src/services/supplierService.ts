import { getRow, saveRow, type Plain, type StoreEnv } from '@/db/rowStore';
import { GST_STATE_CODES, stateCodeFromGstin, validateGstin } from '@/domain/gst';
import type { SupplierRegistration } from '@/domain/purchaseCalc';

export class SupplierError extends Error {}

export interface SupplierInput {
  name: string;
  registrationType: SupplierRegistration;
  contactPerson?: string; phone?: string; altPhone?: string; email?: string;
  address?: string; city?: string; district?: string; state?: string; stateCode?: string; pinCode?: string; country?: string;
  gstin?: string; pan?: string;
  bankName?: string; bankAccountHolder?: string; bankAccountNumber?: string; bankIfsc?: string; bankBranch?: string;
  notes?: string;
}

const nz = (s?: string | null) => (s && s.trim() ? s.trim() : null);

export function validateSupplierInput(i: SupplierInput): string[] {
  const errs: string[] = [];
  if (!i.name.trim()) errs.push('Enter the supplier name.');
  const gstin = nz(i.gstin)?.toUpperCase();
  if (gstin) {
    const v = validateGstin(gstin);
    if (!v.valid) errs.push(`GSTIN looks wrong: ${v.reason ?? 'check the 15 characters on the supplier\'s bill'}.`);
    if (i.registrationType === 'unregistered') errs.push('An unregistered supplier does not have a GSTIN. Choose "Registered" or clear the GSTIN.');
  }
  const pan = nz(i.pan)?.toUpperCase();
  if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) errs.push('PAN should look like ABCDE1234F.');
  const ifsc = nz(i.bankIfsc)?.toUpperCase();
  if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) errs.push('IFSC should be 11 characters, like SBIN0001234.');
  if (nz(i.email) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(i.email!.trim())) errs.push('The email address does not look right.');
  const sc = nz(i.stateCode);
  if (sc && !GST_STATE_CODES[sc]) errs.push('The state code is not a valid GST state code.');
  return errs;
}

export async function saveSupplier(env: StoreEnv, i: SupplierInput, id?: string): Promise<Plain> {
  const errs = validateSupplierInput(i);
  if (errs.length) throw new SupplierError(errs.join('\n'));
  const gstin = nz(i.gstin)?.toUpperCase() ?? null;
  if (gstin) {
    const dup = await env.db.first<{ id: string; name: string }>(`SELECT id, name FROM suppliers WHERE gstin = ? AND deleted_at IS NULL AND id <> ?`, [gstin, id ?? '']);
    if (dup) throw new SupplierError(`A supplier with this GSTIN already exists: ${dup.name}.`);
  }
  const stateCode = nz(i.stateCode) ?? (gstin ? stateCodeFromGstin(gstin) : null);
  return saveRow(env, 'suppliers', {
    id, name: i.name.trim(), contact_person: nz(i.contactPerson), phone: nz(i.phone), alt_phone: nz(i.altPhone), email: nz(i.email),
    address: nz(i.address), city: nz(i.city), district: nz(i.district), state: nz(i.state) ?? (stateCode ? GST_STATE_CODES[stateCode] ?? null : null),
    state_code: stateCode, pin_code: nz(i.pinCode), country: nz(i.country) ?? 'India', gstin, pan: nz(i.pan)?.toUpperCase() ?? null,
    registration_type: i.registrationType, bank_name: nz(i.bankName), bank_account_holder: nz(i.bankAccountHolder),
    bank_account_number: nz(i.bankAccountNumber), bank_ifsc: nz(i.bankIfsc)?.toUpperCase() ?? null, bank_branch: nz(i.bankBranch),
    notes: nz(i.notes), archived: false,
  });
}

export async function archiveSupplier(env: StoreEnv, id: string, archived: boolean): Promise<void> {
  const s = await getRow(env.db, 'suppliers', id);
  if (!s) throw new SupplierError('Supplier not found.');
  await saveRow(env, 'suppliers', { id, archived });
}
