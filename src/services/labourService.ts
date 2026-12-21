import { getRow, saveRow, type Plain, type StoreEnv } from '@/db/rowStore';
import { parseRupeesToPaise } from '@/domain/money';

/** Labour paid per brick: work entries add to what is owed, payment entries reduce it. */

export class LabourError extends Error {}

const nz = (s?: string | null) => (s && s.trim() ? s.trim() : null);
const isoDate = /^\d{4}-\d{2}-\d{2}$/;

/** "1,500" / "1500" -> 1500. Whole bricks only. */
export function parseBricks(s: string): number | null {
  const t = s.replace(/[,\s]/g, '');
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export async function saveLabourer(env: StoreEnv, v: { name: string; phone?: string; ratePerBrick: string; notes?: string }, id?: string): Promise<Plain> {
  if (!v.name.trim()) throw new LabourError('Enter the labourer name');
  const rate = parseRupeesToPaise(v.ratePerBrick || '0');
  if (rate === null || rate < 0) throw new LabourError('Enter a valid rate per brick');
  return saveRow(env, 'labourers', { id, name: v.name.trim(), phone: nz(v.phone), rate_per_brick_paise: rate, notes: nz(v.notes), archived: false });
}

export const archiveLabourer = (env: StoreEnv, id: string, archived: boolean) => saveRow(env, 'labourers', { id, archived });

async function requireLabourer(env: StoreEnv, id: string) {
  const l = await getRow(env.db, 'labourers', id);
  if (!l || l.deleted_at) throw new LabourError('Labourer not found');
  return l;
}

/** Bricks made on a date, at a rate per brick (defaults to the labourer's rate). Amount = bricks × rate. */
export async function addWork(env: StoreEnv, p: { labourerId: string; date: string; bricks: string; ratePerBrick?: string; notes?: string }): Promise<Plain> {
  const l = await requireLabourer(env, p.labourerId);
  if (!isoDate.test(p.date)) throw new LabourError('Pick a valid date');
  const bricks = parseBricks(p.bricks);
  if (bricks === null) throw new LabourError('Enter the number of bricks (whole number, more than zero)');
  const rate = p.ratePerBrick?.trim() ? parseRupeesToPaise(p.ratePerBrick) : Number(l.rate_per_brick_paise);
  if (rate === null || rate <= 0) throw new LabourError('Enter the rate per brick (more than zero)');
  return saveRow(env, 'labour_entries', {
    labourer_id: p.labourerId, entry_date: p.date, entry_type: 'work', bricks, rate_paise: rate, amount_paise: bricks * rate, notes: nz(p.notes),
  });
}

export async function addPayment(env: StoreEnv, p: { labourerId: string; date: string; amount: string; method?: string; notes?: string }): Promise<Plain> {
  await requireLabourer(env, p.labourerId);
  if (!isoDate.test(p.date)) throw new LabourError('Pick a valid date');
  const amount = parseRupeesToPaise(p.amount);
  if (amount === null || amount <= 0) throw new LabourError('Enter the amount paid (more than zero)');
  return saveRow(env, 'labour_entries', {
    labourer_id: p.labourerId, entry_date: p.date, entry_type: 'payment', bricks: 0, rate_paise: 0, amount_paise: amount, method: nz(p.method) ?? 'Cash', notes: nz(p.notes),
  });
}

export async function voidEntry(env: StoreEnv, id: string): Promise<true> {
  const e = await getRow(env.db, 'labour_entries', id);
  if (!e || e.deleted_at) throw new LabourError('Entry not found');
  await saveRow(env, 'labour_entries', { id, deleted_at: env.clock.now() });
  return true;
}
