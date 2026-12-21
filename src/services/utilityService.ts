import { getRow, restoreRow, saveRow, type Plain, type StoreEnv } from '@/db/rowStore';
import type { Row } from '@/db/types';
import { formatINR, parseQtyToMilli, parseRupeesToPaise } from '@/domain/money';

/** Electricity (and other running-cost) bills. Each bill has the date it arrived, the period it covers, the amount and a pay-by date; payments are tracked apart. */

export class UtilityError extends Error {}

export type BillType = 'electricity' | 'water' | 'fuel' | 'other';
export const BILL_TYPES: { value: BillType; label: string }[] = [
  { value: 'electricity', label: 'Electricity' }, { value: 'water', label: 'Water' }, { value: 'fuel', label: 'Diesel / fuel' }, { value: 'other', label: 'Other' },
];

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const nz = (s?: string | null) => (s && s.trim() ? s.trim() : null);

export interface BillInput {
  id?: string; type: BillType; billNo?: string; billDate: string; periodFrom?: string; periodTo?: string;
  /** Units consumed (kWh for electricity), optional. */ units?: string; amount: string; dueDate?: string; notes?: string;
}

async function paidFor(env: StoreEnv, billId: string): Promise<number> {
  const r = await env.db.first<{ s: number | null }>(`SELECT SUM(amount_paise) AS s FROM utility_payments WHERE bill_id=? AND deleted_at IS NULL`, [billId]);
  return Number(r?.s ?? 0);
}

export async function saveBill(env: StoreEnv, b: BillInput): Promise<Plain> {
  if (!BILL_TYPES.some((t) => t.value === b.type)) throw new UtilityError('Choose the type of bill');
  if (!isoDate.test(b.billDate)) throw new UtilityError('Pick the date the bill was received');
  if (b.periodFrom && !isoDate.test(b.periodFrom)) throw new UtilityError('Billing period start is invalid');
  if (b.periodTo && !isoDate.test(b.periodTo)) throw new UtilityError('Billing period end is invalid');
  if (!!b.periodFrom !== !!b.periodTo) throw new UtilityError('Enter both the start and the end of the billing period, or neither');
  if (b.periodFrom && b.periodTo && b.periodTo < b.periodFrom) throw new UtilityError('The billing period must end after it starts');
  if (b.dueDate && !isoDate.test(b.dueDate)) throw new UtilityError('Last date to pay is invalid');
  const amount = parseRupeesToPaise(b.amount);
  if (amount === null || amount <= 0) throw new UtilityError('Enter the bill amount (more than zero)');
  const units = b.units?.trim() ? parseQtyToMilli(b.units) : 0;
  if (units === null || units < 0) throw new UtilityError('Enter valid units consumed');
  return env.db.transaction(async () => {
    if (b.id) {
      const e = await getRow(env.db, 'utility_bills', b.id);
      if (!e || e.deleted_at) throw new UtilityError('Bill not found');
      const paid = await paidFor(env, b.id);
      if (paid > amount) throw new UtilityError(`The amount cannot be lower than ${formatINR(paid)} already paid. Void a payment first.`);
    }
    return saveRow(env, 'utility_bills', {
      id: b.id, bill_type: b.type, bill_no: nz(b.billNo), bill_date: b.billDate, period_from: nz(b.periodFrom), period_to: nz(b.periodTo),
      units_milli: units, amount_paise: amount, due_date: nz(b.dueDate), notes: nz(b.notes),
    }, { inTx: true });
  });
}

export async function deleteBill(env: StoreEnv, id: string): Promise<true> {
  await env.db.transaction(async () => {
    const b = await getRow(env.db, 'utility_bills', id);
    if (!b || b.deleted_at) throw new UtilityError('Bill not found');
    const now = env.clock.now();
    for (const p of await env.db.all<Row>(`SELECT id FROM utility_payments WHERE bill_id=? AND deleted_at IS NULL`, [id])) await saveRow(env, 'utility_payments', { id: p.id, deleted_at: now }, { inTx: true });
    await saveRow(env, 'utility_bills', { id, deleted_at: now }, { inTx: true });
  });
  return true;
}

export async function restoreBill(env: StoreEnv, id: string): Promise<true> {
  await env.db.transaction(async () => {
    const b = await getRow(env.db, 'utility_bills', id);
    if (!b || !b.deleted_at) throw new UtilityError('Bill not found');
    const stamp = b.deleted_at as string;
    for (const p of await env.db.all<Row>(`SELECT id FROM utility_payments WHERE bill_id=? AND deleted_at=?`, [id, stamp])) await restoreRow(env, 'utility_payments', p.id as string, { inTx: true });
    await restoreRow(env, 'utility_bills', id, { inTx: true });
  });
  return true;
}

export interface BillPaymentInput { billId: string; date: string; amount: string; method?: string; reference?: string; notes?: string }

export async function recordBillPayment(env: StoreEnv, p: BillPaymentInput): Promise<Plain> {
  if (!isoDate.test(p.date)) throw new UtilityError('Pick a valid payment date');
  const amount = parseRupeesToPaise(p.amount);
  if (amount === null || amount <= 0) throw new UtilityError('Enter the amount paid (more than zero)');
  return env.db.transaction(async () => {
    const b = await getRow(env.db, 'utility_bills', p.billId);
    if (!b || b.deleted_at) throw new UtilityError('Bill not found');
    const outstanding = Number(b.amount_paise) - (await paidFor(env, p.billId));
    if (amount > outstanding) throw new UtilityError(`That is more than the balance: ${formatINR(outstanding)} is still to pay.`);
    return saveRow(env, 'utility_payments', { bill_id: p.billId, payment_date: p.date, amount_paise: amount, method: nz(p.method) ?? 'Cash', reference: nz(p.reference), notes: nz(p.notes) }, { inTx: true });
  });
}

export async function voidBillPayment(env: StoreEnv, id: string): Promise<true> {
  const x = await getRow(env.db, 'utility_payments', id);
  if (!x || x.deleted_at) throw new UtilityError('Payment not found');
  await saveRow(env, 'utility_payments', { id, deleted_at: env.clock.now() });
  return true;
}

export async function restoreBillPayment(env: StoreEnv, id: string): Promise<true> {
  await env.db.transaction(async () => {
    const x = await getRow(env.db, 'utility_payments', id);
    if (!x || !x.deleted_at) throw new UtilityError('Payment not found');
    const b = await getRow(env.db, 'utility_bills', x.bill_id as string);
    if (!b || b.deleted_at) throw new UtilityError('The bill for this payment no longer exists');
    if ((await paidFor(env, x.bill_id as string)) + Number(x.amount_paise) > Number(b.amount_paise)) throw new UtilityError('Restoring this payment would pay more than the bill');
    await restoreRow(env, 'utility_payments', id, { inTx: true });
  });
  return true;
}
