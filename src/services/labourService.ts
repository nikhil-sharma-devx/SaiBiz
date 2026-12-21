import { localDateIso } from '@/domain/localDate';
import { getRow, restoreRow, saveRow, type Plain, type StoreEnv } from '@/db/rowStore';
import type { Row } from '@/db/types';
import { parseQtyToMilli, parseRupeesToPaise } from '@/domain/money';
import { PAYMENT_TYPES, productionCostPaise, isLoadingActivity, type Activity, type PaymentType } from '@/domain/labourLedger';
import { getOpsSettings } from './opsSettings';
import { ensureTracked, StockError, syncSourcedMovement } from './stockService';

/**
 * Labour groups are paid for what they produce: cost = quantity x rate. Payments are separate, any time, any amount.
 * Attendance is recorded for information only and never changes what a group is owed.
 */

export class LabourError extends Error {}

const nz = (s?: string | null) => (s && s.trim() ? s.trim() : null);
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
const needDate = (d: string) => { if (!isoDate.test(d)) throw new LabourError('Pick a valid date'); };

// ------------------------------------------------------------------ groups
export interface GroupInput {
  name: string; contactPerson?: string; phone?: string; defaultRate: string; unit: string; workCategory?: string; joinedDate?: string; isActive?: boolean; notes?: string;
  /** How many bricks one brick rate covers: 1 (per brick) or 1000 (per 1000 bricks). Default 1. */
  ratePer?: number;
  /** Optional separate rate for loading / unloading work, ₹ per `loadingUnit` (per `loadingRatePer` of them). */
  loadingRate?: string;
  loadingRatePer?: number;
  loadingUnit?: string;
}

export async function saveGroup(env: StoreEnv, v: GroupInput, id?: string): Promise<Plain> {
  if (!v.name.trim()) throw new LabourError('Enter the group or contractor name');
  const rate = parseRupeesToPaise(v.defaultRate || '0');
  if (rate === null || rate < 0) throw new LabourError('Enter a valid rate per unit');
  if (!v.unit.trim()) throw new LabourError('Enter the production unit (brick, piece, kg…)');
  if (v.joinedDate && !isoDate.test(v.joinedDate)) throw new LabourError('Joining date is invalid');
  const ratePer = v.ratePer ?? 1;
  if (!Number.isInteger(ratePer) || ratePer < 1) throw new LabourError('The rate basis must be 1 or 1000 units');
  const loadingRate = v.loadingRate?.trim() ? parseRupeesToPaise(v.loadingRate) : 0;
  if (loadingRate === null || loadingRate < 0) throw new LabourError('Enter a valid loading / unloading rate');
  const loadingRatePer = v.loadingRatePer ?? 1;
  if (!Number.isInteger(loadingRatePer) || loadingRatePer < 1) throw new LabourError('The loading rate basis must be a whole number');
  return saveRow(env, 'labour_groups', {
    id, name: v.name.trim(), contact_person: nz(v.contactPerson), phone: nz(v.phone), default_rate_paise: rate, unit: v.unit.trim(),
    work_category: nz(v.workCategory), joined_date: nz(v.joinedDate), is_active: v.isActive ?? true, notes: nz(v.notes),
    rate_per: ratePer, loading_rate_paise: loadingRate, loading_rate_per: loadingRatePer, loading_unit: nz(v.loadingUnit),
  });
}

export const setGroupActive = (env: StoreEnv, id: string, active: boolean) => saveRow(env, 'labour_groups', { id, is_active: active });

async function requireGroup(env: StoreEnv, id: string): Promise<Plain> {
  const g = await getRow(env.db, 'labour_groups', id);
  if (!g || g.deleted_at) throw new LabourError('Labour group not found');
  return g;
}

// ------------------------------------------------------------------ members
export interface MemberInput { name: string; phone?: string; joinedDate?: string; notes?: string; groupId?: string | null }

export async function saveMember(env: StoreEnv, v: MemberInput, id?: string): Promise<Plain> {
  if (!v.name.trim()) throw new LabourError('Enter the labour member name');
  if (v.joinedDate && !isoDate.test(v.joinedDate)) throw new LabourError('Joining date is invalid');
  return env.db.transaction(async () => {
    const m = await saveRow(env, 'labour_members', {
      id, name: v.name.trim(), phone: nz(v.phone), joined_date: nz(v.joinedDate), notes: nz(v.notes), ...(id ? {} : { is_active: true }),
    }, { inTx: true });
    if (!id && v.groupId) {
      await requireGroup(env, v.groupId);
      await saveRow(env, 'labour_group_memberships', { member_id: m.id, group_id: v.groupId, from_date: v.joinedDate || localDateIso(), to_date: null }, { inTx: true });
    }
    return m;
  });
}

export const setMemberActive = (env: StoreEnv, id: string, active: boolean) => saveRow(env, 'labour_members', { id, is_active: active });

async function openMembership(env: StoreEnv, memberId: string) {
  return env.db.first<Row>(`SELECT * FROM labour_group_memberships WHERE member_id=? AND to_date IS NULL AND deleted_at IS NULL ORDER BY from_date DESC`, [memberId]);
}

/**
 * Move a member to another group (or out of any group when toGroupId is null) from `date`. The old membership is closed, not
 * edited away, so attendance and the group's history before `date` stay exactly as they were.
 * A member belongs to a group on day d when from <= d and (to is empty or d < to).
 */
export async function transferMember(env: StoreEnv, memberId: string, toGroupId: string | null, date: string): Promise<true> {
  needDate(date);
  await env.db.transaction(async () => {
    const m = await getRow(env.db, 'labour_members', memberId);
    if (!m || m.deleted_at) throw new LabourError('Labour member not found');
    if (toGroupId) await requireGroup(env, toGroupId);
    const open = await openMembership(env, memberId);
    if (open && open.group_id === toGroupId) return;
    if (open) {
      if (date < String(open.from_date)) throw new LabourError('The transfer date is before the member joined the current group');
      // Same-day change: the old row would be empty, so just drop it from the history.
      if (date === String(open.from_date)) await saveRow(env, 'labour_group_memberships', { id: open.id, deleted_at: env.clock.now() }, { inTx: true });
      else await saveRow(env, 'labour_group_memberships', { id: open.id, to_date: date }, { inTx: true });
    }
    if (toGroupId) await saveRow(env, 'labour_group_memberships', { member_id: memberId, group_id: toGroupId, from_date: date, to_date: null }, { inTx: true });
  });
  return true;
}

// ------------------------------------------------------------------ attendance
export interface AttendanceRowInput { memberId?: string | null; workerName?: string; present: boolean; minutes?: number | null; remarks?: string }

/** Replace the attendance of one group on one day. Returns how many were present. */
export async function saveAttendance(env: StoreEnv, p: { groupId: string; date: string; rows: AttendanceRowInput[] }): Promise<number> {
  needDate(p.date);
  return env.db.transaction(async () => {
    await requireGroup(env, p.groupId);
    const seen = new Set<string>();
    for (const r of p.rows) {
      if (!r.memberId && !r.workerName?.trim()) throw new LabourError('Every temporary labourer needs a name');
      if (r.minutes != null && (!Number.isInteger(r.minutes) || r.minutes < 0 || r.minutes > 24 * 60)) throw new LabourError('Working hours must be between 0 and 24');
      if (r.memberId) { if (seen.has(r.memberId)) throw new LabourError('A member is listed twice'); seen.add(r.memberId); }
    }
    const old = await env.db.all<Row>(`SELECT id FROM labour_attendance WHERE group_id=? AND attendance_date=? AND deleted_at IS NULL`, [p.groupId, p.date]);
    for (const o of old) await saveRow(env, 'labour_attendance', { id: o.id, deleted_at: env.clock.now() }, { inTx: true });
    for (const r of p.rows) {
      await saveRow(env, 'labour_attendance', {
        attendance_date: p.date, group_id: p.groupId, member_id: r.memberId ?? null, worker_name: r.memberId ? null : r.workerName!.trim(),
        present: r.present, minutes: r.minutes ?? null, remarks: nz(r.remarks),
      }, { inTx: true });
    }
    return p.rows.filter((r) => r.present).length;
  });
}

// ------------------------------------------------------------------ production
export interface ProductionInput {
  id?: string;
  groupId: string;
  date: string;
  quantity: string;
  /** Blank = the group's default rate. The rate used is stored on the entry and never changes afterwards. */
  ratePerUnit?: string;
  productId?: string | null;
  productName?: string;
  /** Blank = the number marked present for this group on this date. */
  labourers?: string;
  startTime?: string;
  endTime?: string;
  shift?: string;
  notes?: string;
  /** Loading groups: 'loading' (default) or 'unloading'. Brick-making groups are always 'production'. */
  activity?: Activity;
  /** Loading groups: the transport trip this work was for (information only). */
  tripId?: string | null;
}

export async function saveProduction(env: StoreEnv, p: ProductionInput): Promise<Plain> {
  needDate(p.date);
  const qty = parseQtyToMilli(p.quantity);
  if (qty === null || qty <= 0) throw new LabourError('Enter the production quantity (more than zero)');
  if (p.startTime && !hhmm.test(p.startTime)) throw new LabourError('Start time must look like 09:00');
  if (p.endTime && !hhmm.test(p.endTime)) throw new LabourError('End time must look like 13:00');
  if (p.startTime && p.endTime && p.endTime <= p.startTime) throw new LabourError('End time must be after the start time');

  return env.db.transaction(async () => {
    const group = await requireGroup(env, p.groupId);
    const existing = p.id ? await getRow(env.db, 'production_entries', p.id) : null;
    if (p.id && (!existing || existing.deleted_at)) throw new LabourError('Production entry not found');
    const activity: Activity = (['production', 'removal', 'loading', 'unloading'] as const).includes(p.activity as Activity) ? (p.activity as Activity) : 'production';
    const loading = isLoadingActivity(activity);
    // The rate in force is copied onto the entry: changing a group's default later never touches this one.
    // Removing bricks from the plywood is part of the brick price, so it earns nothing on its own.
    const groupRate = loading ? Number(group.loading_rate_paise ?? 0) : Number(group.default_rate_paise);
    const rate = activity === 'removal' ? 0 : p.ratePerUnit?.trim() ? parseRupeesToPaise(p.ratePerUnit) : groupRate;
    if (rate === null || (activity !== 'removal' && rate <= 0)) {
      throw new LabourError(loading ? 'Set a loading / unloading rate on the group, or enter one for this entry' : 'Enter the rate per unit (more than zero)');
    }
    // An existing entry of the same kind keeps the rate basis it was saved with; otherwise the group's current basis applies.
    const sameKind = !!existing && (isLoadingActivity(existing.activity as Activity) === loading) && existing.activity !== 'removal';
    const groupPer = Number((loading ? group.loading_rate_per : group.rate_per) ?? 1) || 1;
    const ratePer = activity === 'removal' ? 1 : sameKind ? Number(existing!.rate_per ?? 1) || groupPer : groupPer;
    if (p.tripId) {
      const trip = await getRow(env.db, 'transport_trips', p.tripId);
      if (!trip || trip.deleted_at) throw new LabourError('Transport trip not found');
    }

    let labourers: number;
    if (p.labourers?.trim()) {
      if (!/^\d+$/.test(p.labourers.trim())) throw new LabourError('Number of labourers must be a whole number');
      labourers = Number(p.labourers.trim());
    } else {
      const c = await env.db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM labour_attendance WHERE group_id=? AND attendance_date=? AND present=1 AND deleted_at IS NULL`, [p.groupId, p.date]);
      labourers = Number(c?.n ?? 0);
    }

    let productName = nz(p.productName);
    let unit = loading ? String(group.loading_unit || 'Trip') : String(group.unit);
    if (p.productId && activity === 'production') {
      const prod = await getRow(env.db, 'products', p.productId);
      if (!prod || prod.deleted_at) throw new LabourError('Product not found');
      productName = String(prod.name);
      unit = String(prod.uom || group.unit);
    }

    const row = await saveRow(env, 'production_entries', {
      id: p.id, entry_date: p.date, start_time: nz(p.startTime), end_time: nz(p.endTime), group_id: p.groupId,
      product_id: activity === 'production' ? p.productId ?? null : null, product_name: productName, labourers_present: labourers, quantity_milli: qty, unit,
      rate_paise: rate, rate_per: ratePer, cost_paise: productionCostPaise(qty, rate, ratePer), shift: nz(p.shift), notes: nz(p.notes),
      activity, trip_id: loading ? p.tripId ?? null : null,
    }, { inTx: true });
    // Only making bricks changes stock. Removing, loading and unloading move bricks that are already counted.
    await syncProductionStock(env, activity === 'production' ? row : { ...row, product_id: null });
    return row;
  });
}

/** Link production with inventory: a stock-in per production entry, only when the setting is on (or the entry already has one). */
async function syncProductionStock(env: StoreEnv, entry: Plain): Promise<void> {
  const key = `production:${entry.id as string}`;
  const productId = entry.product_id as string | null;
  const ops = await getOpsSettings(env.db);
  const hasMovement = !!(await env.db.first(`SELECT 1 FROM stock_movements WHERE source_key=? AND deleted_at IS NULL`, [key]));
  const label = String(entry.product_name ?? 'this product');
  try {
    if (!productId) { await syncSourcedMovement(env, key, null, label); return; }
    if (!ops.linkProduction && !hasMovement) return;
    await ensureTracked(env, productId);
    await syncSourcedMovement(env, key, {
      productId, type: 'production', quantityMilli: Number(entry.quantity_milli), date: String(entry.entry_date),
      notes: `Production · ${label}`, productionId: entry.id as string,
    }, label);
  } catch (e) { if (e instanceof StockError) throw new LabourError(e.message); throw e; }
}

export async function voidProduction(env: StoreEnv, id: string): Promise<true> {
  await env.db.transaction(async () => {
    const e = await getRow(env.db, 'production_entries', id);
    if (!e || e.deleted_at) throw new LabourError('Production entry not found');
    try { await syncSourcedMovement(env, `production:${id}`, null, String(e.product_name ?? 'this product')); } catch (err) { if (err instanceof StockError) throw new LabourError(err.message); throw err; }
    await saveRow(env, 'production_entries', { id, deleted_at: env.clock.now() }, { inTx: true });
  });
  return true;
}

/** Undo of `voidProduction`: brings the entry back and the stock-in that went with it. */
export async function restoreProduction(env: StoreEnv, id: string): Promise<true> {
  await env.db.transaction(async () => {
    const e = await getRow(env.db, 'production_entries', id);
    if (!e || !e.deleted_at) throw new LabourError('Production entry not found');
    await restoreRow(env, 'production_entries', id, { inTx: true });
    const key = `production:${id}`;
    const live = await env.db.first(`SELECT 1 FROM stock_movements WHERE source_key=? AND deleted_at IS NULL`, [key]);
    if (!live) {
      const gone = await env.db.first<Row>(`SELECT id FROM stock_movements WHERE source_key=? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 1`, [key]);
      if (gone) await restoreRow(env, 'stock_movements', gone.id as string, { inTx: true });
    }
    await syncProductionStock(env, { ...e, deleted_at: null });
  });
  return true;
}

// ------------------------------------------------------------------ payments
export interface LabourPaymentInput { groupId: string; date: string; amount: string; method?: string; reference?: string; type?: PaymentType; notes?: string }

/** Payments need no production: advances, part payments and over-payments are all fine and carry forward as the balance. */
export async function addLabourPayment(env: StoreEnv, p: LabourPaymentInput): Promise<Plain> {
  needDate(p.date);
  const amount = parseRupeesToPaise(p.amount);
  if (amount === null || amount <= 0) throw new LabourError('Enter the amount paid (more than zero)');
  const type = p.type ?? 'regular';
  if (!PAYMENT_TYPES.includes(type)) throw new LabourError('Choose a payment type');
  await requireGroup(env, p.groupId);
  return saveRow(env, 'labour_payments', {
    group_id: p.groupId, payment_date: p.date, amount_paise: amount, method: nz(p.method) ?? 'Cash', reference: nz(p.reference), payment_type: type, notes: nz(p.notes),
  });
}

/** Undo of `voidLabourPayment`. */
export async function restoreLabourPayment(env: StoreEnv, id: string): Promise<true> {
  const x = await getRow(env.db, 'labour_payments', id);
  if (!x || !x.deleted_at) throw new LabourError('Payment not found');
  await restoreRow(env, 'labour_payments', id);
  return true;
}

export async function voidLabourPayment(env: StoreEnv, id: string): Promise<true> {
  const x = await getRow(env.db, 'labour_payments', id);
  if (!x || x.deleted_at) throw new LabourError('Payment not found');
  await saveRow(env, 'labour_payments', { id, deleted_at: env.clock.now() });
  return true;
}
