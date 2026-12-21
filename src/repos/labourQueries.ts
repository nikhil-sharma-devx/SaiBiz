import type { Db, Row } from '@/db/types';
import { decodeRow, type Plain } from '@/db/rowStore';
import { ACTIVITY_LABEL, addDaysIso, buildLedger, monthKey, weekStartIso, type Activity, type LedgerRow, type LedgerTotals } from '@/domain/labourLedger';

/** Read-only labour / production queries. Balances are derived from the rows every time. */

export interface GroupRow {
  id: string; name: string; contactPerson: string | null; phone: string | null; defaultRatePaise: number; unit: string; workCategory: string | null;
  joinedDate: string | null; isActive: boolean; notes: string | null; ratePer: number; loadingRatePaise: number; loadingRatePer: number; loadingUnit: string | null;
}
const groupOf = (r: Plain): GroupRow => ({
  id: r.id as string, name: r.name as string, contactPerson: (r.contact_person as string) ?? null, phone: (r.phone as string) ?? null,
  defaultRatePaise: Number(r.default_rate_paise), unit: r.unit as string, workCategory: (r.work_category as string) ?? null,
  joinedDate: (r.joined_date as string) ?? null, isActive: !!r.is_active, notes: (r.notes as string) ?? null,
  ratePer: Number(r.rate_per ?? 1) || 1, loadingRatePaise: Number(r.loading_rate_paise ?? 0), loadingRatePer: Number(r.loading_rate_per ?? 1) || 1, loadingUnit: (r.loading_unit as string) ?? null,
});

export async function listGroups(db: Db, includeInactive = true): Promise<GroupRow[]> {
  const rows = await db.all<Row>(`SELECT * FROM labour_groups WHERE deleted_at IS NULL ${includeInactive ? '' : 'AND is_active=1'} ORDER BY is_active DESC, name COLLATE NOCASE`);
  return rows.map((r) => groupOf(decodeRow('labour_groups', r)));
}

export async function getGroup(db: Db, id: string): Promise<GroupRow | null> {
  const r = await db.first<Row>(`SELECT * FROM labour_groups WHERE id=? AND deleted_at IS NULL`, [id]);
  return r ? groupOf(decodeRow('labour_groups', r)) : null;
}

export interface GroupSummary extends GroupRow {
  /** What the crew did today, one line per kind of work (so a split day shows who did what). */
  todayWork: { activity: Activity; labourers: number; quantityMilli: number; unit: string; costPaise: number }[];
  memberCount: number; presentToday: number; todayQtyMilli: number; todayCostPaise: number;
  earnedPaise: number; paidPaise: number; balancePaise: number; lastPaymentDate: string | null; totals: LedgerTotals;
}

async function ledgerSources(db: Db, groupId: string) {
  const prod = await db.all<Row>(`SELECT id, entry_date, created_at, cost_paise, quantity_milli, rate_paise, rate_per, unit, product_name, shift, activity FROM production_entries WHERE group_id=? AND deleted_at IS NULL`, [groupId]);
  const pays = await db.all<Row>(`SELECT id, payment_date, created_at, amount_paise, payment_type, method, reference FROM labour_payments WHERE group_id=? AND deleted_at IS NULL`, [groupId]);
  const q = (milli: number) => (milli / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 });
  return {
    production: prod.map((p) => ({
      id: p.id as string, date: p.entry_date as string, createdAt: p.created_at as string, amountPaise: Number(p.cost_paise),
      description: `${ACTIVITY_LABEL[(p.activity as Activity) ?? 'production'] ?? 'Production'} · ${q(Number(p.quantity_milli))} ${String(p.unit)}${p.product_name ? ` ${String(p.product_name)}` : ''} @ ₹${(Number(p.rate_paise) / 100).toFixed(2)}${Number(p.rate_per) > 1 ? ` per ${Number(p.rate_per)}` : ''}${p.shift ? ` · ${String(p.shift)}` : ''}`,
    })),
    payments: pays.map((p) => ({
      id: p.id as string, date: p.payment_date as string, createdAt: p.created_at as string, amountPaise: Number(p.amount_paise),
      description: `${String(p.payment_type).replace(/^./, (c) => c.toUpperCase())} payment · ${String(p.method)}${p.reference ? ` · ${String(p.reference)}` : ''}`,
    })),
  };
}

export type LedgerFilter = { from?: string; to?: string; type?: 'all' | 'production' | 'payment' };

/** Ledger with the true running balance. Filters only hide rows; the balance column still reflects all earlier history. */
export async function groupLedger(db: Db, groupId: string, f: LedgerFilter = {}): Promise<{ rows: LedgerRow[]; totals: LedgerTotals }> {
  const src = await ledgerSources(db, groupId);
  const full = buildLedger(src.production, src.payments);
  const rows = full.rows.filter((r) => (!f.from || r.date >= f.from) && (!f.to || r.date <= f.to) && (!f.type || f.type === 'all' || r.kind === f.type));
  return { rows, totals: full.totals };
}

export async function groupSummaries(db: Db, today: string, includeInactive = false): Promise<GroupSummary[]> {
  const groups = await listGroups(db, includeInactive);
  const out: GroupSummary[] = [];
  for (const g of groups) {
    const { totals } = await groupLedger(db, g.id);
    const mc = await db.first<{ n: number }>(
      `SELECT COUNT(DISTINCT m.id) AS n FROM labour_group_memberships ms JOIN labour_members m ON m.id = ms.member_id
        WHERE ms.group_id=? AND ms.deleted_at IS NULL AND m.deleted_at IS NULL AND m.is_active=1 AND ms.to_date IS NULL`, [g.id]);
    const pr = await db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM labour_attendance WHERE group_id=? AND attendance_date=? AND present=1 AND deleted_at IS NULL`, [g.id, today]);
    const td = await db.first<{ q: number | null; c: number | null }>(`SELECT SUM(CASE WHEN activity='production' THEN quantity_milli ELSE 0 END) q, SUM(cost_paise) c FROM production_entries WHERE group_id=? AND entry_date=? AND deleted_at IS NULL`, [g.id, today]);
    const split = await db.all<Row>(`SELECT activity, SUM(labourers_present) n, SUM(quantity_milli) q, SUM(cost_paise) c, MAX(unit) u FROM production_entries WHERE group_id=? AND entry_date=? AND deleted_at IS NULL GROUP BY activity`, [g.id, today]);
    out.push({
      ...g, todayWork: split.map((r) => ({ activity: r.activity as Activity, labourers: Number(r.n ?? 0), quantityMilli: Number(r.q ?? 0), unit: r.u as string, costPaise: Number(r.c ?? 0) })), memberCount: Number(mc?.n ?? 0), presentToday: Number(pr?.n ?? 0), todayQtyMilli: Number(td?.q ?? 0), todayCostPaise: Number(td?.c ?? 0),
      earnedPaise: totals.earnedPaise, paidPaise: totals.paidPaise, balancePaise: totals.balancePaise, lastPaymentDate: totals.lastPaymentDate, totals,
    });
  }
  return out;
}

// ------------------------------------------------------------------ members and attendance
export interface MemberRow { id: string; name: string; phone: string | null; joinedDate: string | null; isActive: boolean; notes: string | null; groupId: string | null; groupName: string | null }

export async function listMembers(db: Db, includeInactive = true): Promise<MemberRow[]> {
  const rows = await db.all<Row>(
    `SELECT m.*, g.id AS gid, g.name AS gname FROM labour_members m
       LEFT JOIN labour_group_memberships ms ON ms.member_id = m.id AND ms.to_date IS NULL AND ms.deleted_at IS NULL
       LEFT JOIN labour_groups g ON g.id = ms.group_id AND g.deleted_at IS NULL
      WHERE m.deleted_at IS NULL ${includeInactive ? '' : 'AND m.is_active=1'} ORDER BY m.is_active DESC, m.name COLLATE NOCASE`);
  return rows.map((r) => ({
    id: r.id as string, name: r.name as string, phone: (r.phone as string) ?? null, joinedDate: (r.joined_date as string) ?? null, isActive: !!r.is_active,
    notes: (r.notes as string) ?? null, groupId: (r.gid as string) ?? null, groupName: (r.gname as string) ?? null,
  }));
}

/** Active members of a group on a given date (history-correct: uses the memberships in force that day). */
export async function membersOfGroupOn(db: Db, groupId: string, date: string): Promise<{ id: string; name: string }[]> {
  const rows = await db.all<Row>(
    `SELECT DISTINCT m.id, m.name FROM labour_group_memberships ms JOIN labour_members m ON m.id = ms.member_id
      WHERE ms.group_id=? AND ms.deleted_at IS NULL AND m.deleted_at IS NULL AND m.is_active=1
        AND ms.from_date <= ? AND (ms.to_date IS NULL OR ? < ms.to_date) ORDER BY m.name COLLATE NOCASE`, [groupId, date, date]);
  return rows.map((r) => ({ id: r.id as string, name: r.name as string }));
}

export interface AttendanceLine { memberId: string | null; name: string; present: boolean; minutes: number | null; remarks: string | null }

/** The saved attendance of a group on a date (members and temporary labourers). */
export async function attendanceFor(db: Db, groupId: string, date: string): Promise<AttendanceLine[]> {
  const rows = await db.all<Row>(
    `SELECT a.member_id, a.worker_name, a.present, a.minutes, a.remarks, m.name AS mname FROM labour_attendance a LEFT JOIN labour_members m ON m.id = a.member_id
      WHERE a.group_id=? AND a.attendance_date=? AND a.deleted_at IS NULL ORDER BY a.created_at`, [groupId, date]);
  return rows.map((r) => ({ memberId: (r.member_id as string) ?? null, name: String(r.mname ?? r.worker_name ?? ''), present: !!r.present, minutes: r.minutes == null ? null : Number(r.minutes), remarks: (r.remarks as string) ?? null }));
}

// ------------------------------------------------------------------ production lists
export interface ProductionRow {
  id: string; date: string; startTime: string | null; endTime: string | null; groupId: string; groupName: string; productId: string | null; productName: string | null;
  labourers: number; quantityMilli: number; unit: string; ratePaise: number; costPaise: number; shift: string | null; notes: string | null;
  activity: Activity; ratePer: number; tripId: string | null;
}

export async function listProduction(db: Db, f: { from?: string; to?: string; groupId?: string } = {}): Promise<ProductionRow[]> {
  const args: string[] = [];
  const where = ['e.deleted_at IS NULL'];
  if (f.from) { where.push('e.entry_date >= ?'); args.push(f.from); }
  if (f.to) { where.push('e.entry_date <= ?'); args.push(f.to); }
  if (f.groupId) { where.push('e.group_id = ?'); args.push(f.groupId); }
  const rows = await db.all<Row>(
    `SELECT e.*, g.name AS gname FROM production_entries e JOIN labour_groups g ON g.id = e.group_id WHERE ${where.join(' AND ')}
      ORDER BY e.entry_date DESC, COALESCE(e.start_time,'') DESC, e.created_at DESC`, args);
  return rows.map((r) => ({
    id: r.id as string, date: r.entry_date as string, startTime: (r.start_time as string) ?? null, endTime: (r.end_time as string) ?? null, groupId: r.group_id as string,
    groupName: r.gname as string, productId: (r.product_id as string) ?? null, productName: (r.product_name as string) ?? null, labourers: Number(r.labourers_present),
    quantityMilli: Number(r.quantity_milli), unit: r.unit as string, ratePaise: Number(r.rate_paise), costPaise: Number(r.cost_paise), shift: (r.shift as string) ?? null, notes: (r.notes as string) ?? null,
    activity: ((r.activity as Activity) ?? 'production'), ratePer: Number(r.rate_per ?? 1) || 1, tripId: (r.trip_id as string) ?? null,
  }));
}

export interface PaymentRow { id: string; groupId: string; groupName: string; date: string; amountPaise: number; method: string; reference: string | null; type: string; notes: string | null }
export async function listLabourPayments(db: Db, f: { from?: string; to?: string; groupId?: string } = {}): Promise<PaymentRow[]> {
  const args: string[] = [];
  const where = ['p.deleted_at IS NULL'];
  if (f.from) { where.push('p.payment_date >= ?'); args.push(f.from); }
  if (f.to) { where.push('p.payment_date <= ?'); args.push(f.to); }
  if (f.groupId) { where.push('p.group_id = ?'); args.push(f.groupId); }
  const rows = await db.all<Row>(`SELECT p.*, g.name AS gname FROM labour_payments p JOIN labour_groups g ON g.id = p.group_id WHERE ${where.join(' AND ')} ORDER BY p.payment_date DESC, p.created_at DESC`, args);
  return rows.map((r) => ({ id: r.id as string, groupId: r.group_id as string, groupName: r.gname as string, date: r.payment_date as string, amountPaise: Number(r.amount_paise), method: r.method as string, reference: (r.reference as string) ?? null, type: r.payment_type as string, notes: (r.notes as string) ?? null }));
}

// ------------------------------------------------------------------ dashboard and trends
export interface LabourDashboard {
  activeGroups: number; members: number; presentToday: number; todayQtyMilli: number; todayCostPaise: number;
  outstandingPaise: number; advancePaise: number; stockMilli: number;
}

export async function labourDashboard(db: Db, today: string): Promise<LabourDashboard> {
  const groups = await groupSummaries(db, today, true);
  const m = await db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM labour_members WHERE deleted_at IS NULL AND is_active=1`);
  const pr = await db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM labour_attendance WHERE attendance_date=? AND present=1 AND deleted_at IS NULL`, [today]);
  const st = await db.first<{ s: number | null }>(`SELECT SUM(m.quantity_milli) AS s FROM stock_movements m JOIN products p ON p.id=m.product_id WHERE m.deleted_at IS NULL AND p.deleted_at IS NULL AND p.track_inventory=1`);
  return {
    activeGroups: groups.filter((g) => g.isActive).length, members: Number(m?.n ?? 0), presentToday: Number(pr?.n ?? 0),
    todayQtyMilli: groups.reduce((a, g) => a + g.todayQtyMilli, 0), todayCostPaise: groups.reduce((a, g) => a + g.todayCostPaise, 0),
    outstandingPaise: groups.reduce((a, g) => a + Math.max(g.balancePaise, 0), 0), advancePaise: groups.reduce((a, g) => a + Math.max(-g.balancePaise, 0), 0),
    stockMilli: Number(st?.s ?? 0),
  };
}

export type Period = 'day' | 'week' | 'month';
export interface TrendPoint { key: string; label: string; qtyMilli: number; costPaise: number; paidPaise: number }

/** Production, labour cost and payments bucketed by day / week (Monday start) / month, oldest first, gaps filled for days. */
export async function trend(db: Db, from: string, to: string, period: Period, groupId?: string): Promise<TrendPoint[]> {
  const g = groupId ? ' AND group_id = ?' : '';
  const a = groupId ? [from, to, groupId] : [from, to];
  const prod = await db.all<Row>(`SELECT entry_date d, SUM(CASE WHEN activity='production' THEN quantity_milli ELSE 0 END) q, SUM(cost_paise) c FROM production_entries WHERE deleted_at IS NULL AND entry_date BETWEEN ? AND ?${g} GROUP BY entry_date`, a);
  const pay = await db.all<Row>(`SELECT payment_date d, SUM(amount_paise) p FROM labour_payments WHERE deleted_at IS NULL AND payment_date BETWEEN ? AND ?${g} GROUP BY payment_date`, a);
  const keyOf = (d: string) => (period === 'day' ? d : period === 'week' ? weekStartIso(d) : monthKey(d));
  const map = new Map<string, TrendPoint>();
  const slot = (d: string) => {
    const k = keyOf(d);
    let p = map.get(k);
    if (!p) { p = { key: k, label: period === 'month' ? k : k.slice(5).split('-').reverse().join('/'), qtyMilli: 0, costPaise: 0, paidPaise: 0 }; map.set(k, p); }
    return p;
  };
  if (period === 'day') for (let d = from, n = 0; d <= to && n < 400; d = addDaysIso(d, 1), n++) slot(d);
  for (const r of prod) { const p = slot(r.d as string); p.qtyMilli += Number(r.q); p.costPaise += Number(r.c); }
  for (const r of pay) slot(r.d as string).paidPaise += Number(r.p);
  return [...map.values()].sort((x, y) => x.key.localeCompare(y.key));
}
