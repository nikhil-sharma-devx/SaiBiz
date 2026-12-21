import type { Db, Row } from '@/db/types';
import { billShareInRange, burnPerDay, perThousandPaise, type CostKey } from '@/domain/costing';
import { tripPayStatus, type TripPayStatus } from '@/domain/transport';

// ------------------------------------------------------------------ daily batches
export interface BatchRow {
  id: string; date: string; productId: string | null; productName: string | null; bricksMilli: number; notes: string | null;
  materials: { id: string; productId: string | null; name: string; unit: string; quantityMilli: number; unitCostPaise: number; costPaise: number }[];
  materialsPaise: number;
}

async function loadBatches(db: Db, where: string, args: string[]): Promise<BatchRow[]> {
  const rows = await db.all<Row>(`SELECT * FROM production_batches WHERE deleted_at IS NULL AND ${where} ORDER BY batch_date DESC, created_at DESC`, args);
  const out: BatchRow[] = [];
  for (const r of rows) {
    const m = await db.all<Row>(`SELECT * FROM batch_materials WHERE batch_id=? AND deleted_at IS NULL ORDER BY created_at`, [r.id as string]);
    const materials = m.map((x) => ({ id: x.id as string, productId: (x.product_id as string) ?? null, name: (x.product_name as string) ?? '', unit: (x.unit as string) ?? '', quantityMilli: Number(x.quantity_milli), unitCostPaise: Number(x.unit_cost_paise), costPaise: Number(x.cost_paise) }));
    out.push({ id: r.id as string, date: r.batch_date as string, productId: (r.product_id as string) ?? null, productName: (r.product_name as string) ?? null, bricksMilli: Number(r.bricks_made_milli), notes: (r.notes as string) ?? null, materials, materialsPaise: materials.reduce((a, x) => a + x.costPaise, 0) });
  }
  return out;
}

export const listBatches = (db: Db, from: string, to: string) => loadBatches(db, 'batch_date BETWEEN ? AND ?', [from, to]);
export const getBatch = async (db: Db, id: string): Promise<BatchRow | null> => (await loadBatches(db, 'id = ?', [id]))[0] ?? null;

/** Bricks the crews were credited with on a day (used to pre-fill the daily record). */
export async function labourBricksOnDay(db: Db, date: string): Promise<number> {
  const r = await db.first<{ s: number | null }>(`SELECT SUM(quantity_milli) AS s FROM production_entries WHERE entry_date=? AND activity='production' AND deleted_at IS NULL`, [date]);
  return Number(r?.s ?? 0);
}

// ------------------------------------------------------------------ utility bills
export interface BillRow {
  id: string; type: string; billNo: string | null; billDate: string; periodFrom: string | null; periodTo: string | null; unitsMilli: number; amountPaise: number;
  dueDate: string | null; notes: string | null; paidPaise: number; outstandingPaise: number; status: TripPayStatus; lastPaidOn: string | null;
}

const billOf = (r: Row, today: string): BillRow => {
  const paid = Number(r.paid ?? 0);
  const amount = Number(r.amount_paise);
  const { outstandingPaise, status } = tripPayStatus(amount, paid, r.due_date as string | null, today);
  return {
    id: r.id as string, type: r.bill_type as string, billNo: (r.bill_no as string) ?? null, billDate: r.bill_date as string, periodFrom: (r.period_from as string) ?? null, periodTo: (r.period_to as string) ?? null,
    unitsMilli: Number(r.units_milli), amountPaise: amount, dueDate: (r.due_date as string) ?? null, notes: (r.notes as string) ?? null, paidPaise: paid, outstandingPaise, status, lastPaidOn: (r.last_paid as string) ?? null,
  };
};

const BILL_SQL = `SELECT b.*, (SELECT SUM(p.amount_paise) FROM utility_payments p WHERE p.bill_id=b.id AND p.deleted_at IS NULL) AS paid,
                         (SELECT MAX(p.payment_date) FROM utility_payments p WHERE p.bill_id=b.id AND p.deleted_at IS NULL) AS last_paid FROM utility_bills b`;

export async function listBills(db: Db, today: string, type?: string): Promise<BillRow[]> {
  const rows = await db.all<Row>(`${BILL_SQL} WHERE b.deleted_at IS NULL ${type ? 'AND b.bill_type=?' : ''} ORDER BY b.bill_date DESC, b.created_at DESC`, type ? [type] : []);
  return rows.map((r) => billOf(r, today));
}

export interface BillDetail { bill: BillRow; payments: { id: string; date: string; amountPaise: number; method: string; reference: string | null }[] }
export async function getBillDetail(db: Db, id: string, today: string): Promise<BillDetail | null> {
  const rows = await db.all<Row>(`${BILL_SQL} WHERE b.id=? AND b.deleted_at IS NULL`, [id]);
  if (!rows[0]) return null;
  const pays = await db.all<Row>(`SELECT * FROM utility_payments WHERE bill_id=? AND deleted_at IS NULL ORDER BY payment_date, created_at`, [id]);
  return { bill: billOf(rows[0], today), payments: pays.map((p) => ({ id: p.id as string, date: p.payment_date as string, amountPaise: Number(p.amount_paise), method: p.method as string, reference: (p.reference as string) ?? null })) };
}

export interface BillsSummary {
  /** Cost that belongs to the range (period bills spread over their days). */
  costInRangePaise: number; unitsInRangeMilli: number; burnPerDayPaise: number;
  outstandingPaise: number; overduePaise: number; lastPaymentDate: string | null; lastPaymentPaise: number;
}

export async function billsSummary(db: Db, today: string, from: string, to: string, type: string | null = 'electricity'): Promise<BillsSummary> {
  const bills = await listBills(db, today, type ?? undefined);
  let cost = 0; let units = 0; let outstanding = 0; let overdue = 0;
  for (const b of bills) {
    const share = billShareInRange({ amountPaise: b.amountPaise, billDate: b.billDate, periodFrom: b.periodFrom, periodTo: b.periodTo }, from, to);
    cost += share;
    if (b.amountPaise > 0) units += Math.round((b.unitsMilli * share) / b.amountPaise);
    outstanding += b.outstandingPaise;
    if (b.status === 'overdue') overdue += b.outstandingPaise;
  }
  const last = await db.first<Row>(`SELECT p.payment_date d, p.amount_paise a FROM utility_payments p JOIN utility_bills b ON b.id=p.bill_id WHERE p.deleted_at IS NULL AND b.deleted_at IS NULL ${type ? 'AND b.bill_type=?' : ''} ORDER BY p.payment_date DESC, p.created_at DESC LIMIT 1`, type ? [type] : []);
  return { costInRangePaise: cost, unitsInRangeMilli: units, burnPerDayPaise: burnPerDay(cost, from, to), outstandingPaise: outstanding, overduePaise: overdue, lastPaymentDate: (last?.d as string) ?? null, lastPaymentPaise: Number(last?.a ?? 0) };
}

// ------------------------------------------------------------------ the costing report
export interface BrickCosting {
  from: string; to: string; days: number;
  /** Bricks in the daily records, and bricks the crews were credited with (they should match). */
  bricksMilli: number; labourBricksMilli: number; batchDays: number;
  bricksSoldMilli: number; sellPerThousand: number | null;
  /** Every cost for the range. The user chooses which ones make up the price of a brick. */
  costs: Record<CostKey, number>;
  materials: { productId: string | null; name: string; unit: string; quantityMilli: number; costPaise: number }[];
}

/**
 * Everything the plant spent in a date range, kept apart so the owner can choose what counts as the cost of a brick:
 * materials used, brick-making labour, loading labour, electricity (bills spread over their days), outward freight,
 * maintenance and other expenses. Selling price = average pre-GST rate of the brick products on issued invoices in the range.
 */
export async function brickCosting(db: Db, from: string, to: string): Promise<BrickCosting> {
  const batches = await listBatches(db, from, to);
  const bricksMilli = batches.reduce((a, b) => a + b.bricksMilli, 0);
  const matMap = new Map<string, BrickCosting['materials'][number]>();
  for (const b of batches) for (const m of b.materials) {
    const k = m.productId ?? `name:${m.name.trim().toLowerCase()}`;
    const e = matMap.get(k) ?? { productId: m.productId, name: m.name, unit: m.unit, quantityMilli: 0, costPaise: 0 };
    e.quantityMilli += m.quantityMilli; e.costPaise += m.costPaise; matMap.set(k, e);
  }
  const materials = [...matMap.values()].sort((a, b) => b.costPaise - a.costPaise);

  const lab = await db.all<Row>(`SELECT activity, SUM(cost_paise) c, SUM(quantity_milli) q FROM production_entries WHERE deleted_at IS NULL AND entry_date BETWEEN ? AND ? GROUP BY activity`, [from, to]);
  const labOf = (k: string) => Number(lab.find((r) => r.activity === k)?.c ?? 0);
  const el = await billsSummary(db, '9999-12-31', from, to, 'electricity');
  // Water, diesel and every other kind of bill count as plant costs too, under 'other'.
  const allBills = await billsSummary(db, '9999-12-31', from, to, null);
  const sum = async (sql: string) => Number((await db.first<{ s: number | null }>(sql, [from, to]))?.s ?? 0);

  const ids = [...new Set(batches.map((b) => b.productId).filter(Boolean) as string[])];
  let soldTaxable = 0; let soldQty = 0;
  if (ids.length) {
    const r = await db.first<{ t: number | null; q: number | null }>(
      `SELECT SUM(i.taxable_paise) t, SUM(i.quantity_milli) q FROM invoice_items i JOIN invoices v ON v.id=i.invoice_id
        WHERE i.deleted_at IS NULL AND v.deleted_at IS NULL AND v.status='issued' AND v.invoice_date BETWEEN ? AND ? AND i.product_id IN (${ids.map(() => '?').join(',')})`, [from, to, ...ids]);
    soldTaxable = Number(r?.t ?? 0); soldQty = Number(r?.q ?? 0);
  }
  const costs: Record<CostKey, number> = {
    materials: materials.reduce((a, m) => a + m.costPaise, 0),
    labour: labOf('production'),
    loading: labOf('loading') + labOf('unloading'),
    electricity: el.costInRangePaise,
    freight: await sum(`SELECT SUM(freight_paise) s FROM transport_trips WHERE deleted_at IS NULL AND direction='outward' AND trip_date BETWEEN ? AND ?`),
    maintenance: await sum(`SELECT SUM(amount_paise) s FROM maintenance_jobs WHERE deleted_at IS NULL AND job_date BETWEEN ? AND ?`),
    other: (await sum(`SELECT SUM(amount_paise) s FROM expenses WHERE deleted_at IS NULL AND expense_date BETWEEN ? AND ?`)) + Math.max(0, allBills.costInRangePaise - el.costInRangePaise),
  };
  const days = Math.max(1, Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1);
  return {
    from, to, days, bricksMilli, batchDays: new Set(batches.map((b) => b.date)).size, labourBricksMilli: Number(lab.find((r) => r.activity === 'production')?.q ?? 0),
    bricksSoldMilli: soldQty, sellPerThousand: soldQty > 0 ? perThousandPaise(soldTaxable, soldQty) : null, costs, materials,
  };
}

// ------------------------------------------------------------------ maintenance
export interface MaintenanceRow {
  id: string; date: string; category: string; asset: string | null; item: string; vendor: string | null; engineerName: string | null; engineerPhone: string | null;
  partsPaise: number; servicePaise: number; amountPaise: number; paidOn: string | null; nextServiceDate: string | null; notes: string | null;
}
const jobOf = (r: Row): MaintenanceRow => ({
  id: r.id as string, date: r.job_date as string, category: r.category as string, asset: (r.asset as string) ?? null, item: r.item as string, vendor: (r.vendor as string) ?? null,
  engineerName: (r.engineer_name as string) ?? null, engineerPhone: (r.engineer_phone as string) ?? null, partsPaise: Number(r.parts_paise), servicePaise: Number(r.service_paise),
  amountPaise: Number(r.amount_paise), paidOn: (r.paid_on as string) ?? null, nextServiceDate: (r.next_service_date as string) ?? null, notes: (r.notes as string) ?? null,
});

export async function listMaintenance(db: Db, from: string, to: string, category?: string): Promise<MaintenanceRow[]> {
  const rows = await db.all<Row>(`SELECT * FROM maintenance_jobs WHERE deleted_at IS NULL AND job_date BETWEEN ? AND ? ${category ? 'AND category=?' : ''} ORDER BY job_date DESC, created_at DESC`, category ? [from, to, category] : [from, to]);
  return rows.map(jobOf);
}
export async function getMaintenance(db: Db, id: string): Promise<MaintenanceRow | null> {
  const r = await db.first<Row>(`SELECT * FROM maintenance_jobs WHERE id=? AND deleted_at IS NULL`, [id]);
  return r ? jobOf(r) : null;
}

export interface MaintenanceSummary {
  totalPaise: number; partsPaise: number; servicePaise: number; unpaidPaise: number; jobs: number;
  byCategory: { category: string; paise: number; jobs: number }[];
  byAsset: { asset: string; paise: number; jobs: number }[];
  /** Services whose next date has passed or is within 30 days, soonest first. */
  dueSoon: { id: string; asset: string | null; item: string; date: string; overdue: boolean }[];
}

export async function maintenanceSummary(db: Db, from: string, to: string, today: string): Promise<MaintenanceSummary> {
  const jobs = await listMaintenance(db, from, to);
  const cat = new Map<string, { category: string; paise: number; jobs: number }>();
  const asset = new Map<string, { asset: string; paise: number; jobs: number }>();
  for (const j of jobs) {
    const c = cat.get(j.category) ?? { category: j.category, paise: 0, jobs: 0 }; c.paise += j.amountPaise; c.jobs++; cat.set(j.category, c);
    const k = j.asset?.trim() || 'No asset named'; const a = asset.get(k.toLowerCase()) ?? { asset: k, paise: 0, jobs: 0 }; a.paise += j.amountPaise; a.jobs++; asset.set(k.toLowerCase(), a);
  }
  const horizon = new Date(Date.parse(`${today}T00:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10);
  const due = await db.all<Row>(`SELECT id, asset, item, next_service_date d FROM maintenance_jobs WHERE deleted_at IS NULL AND next_service_date IS NOT NULL AND next_service_date <= ? ORDER BY next_service_date`, [horizon]);
  return {
    totalPaise: jobs.reduce((a, j) => a + j.amountPaise, 0), partsPaise: jobs.reduce((a, j) => a + j.partsPaise, 0), servicePaise: jobs.reduce((a, j) => a + j.servicePaise, 0),
    unpaidPaise: jobs.filter((j) => !j.paidOn).reduce((a, j) => a + j.amountPaise, 0), jobs: jobs.length,
    byCategory: [...cat.values()].sort((a, b) => b.paise - a.paise), byAsset: [...asset.values()].sort((a, b) => b.paise - a.paise).slice(0, 8),
    dueSoon: due.map((r) => ({ id: r.id as string, asset: (r.asset as string) ?? null, item: r.item as string, date: r.d as string, overdue: (r.d as string) < today })),
  };
}

/** Assets named before, for quick picking when adding a job. */
export async function knownAssets(db: Db): Promise<string[]> {
  const rows = await db.all<Row>(`SELECT asset, MAX(job_date) d FROM maintenance_jobs WHERE deleted_at IS NULL AND asset IS NOT NULL AND TRIM(asset) <> '' GROUP BY LOWER(asset) ORDER BY d DESC LIMIT 30`);
  return rows.map((r) => r.asset as string);
}

/** Loose materials typed before (name, unit, last cost), so they can be picked next time instead of retyped. */
export async function looseMaterials(db: Db): Promise<{ name: string; unit: string; costPaise: number }[]> {
  const rows = await db.all<Row>(`SELECT product_name n, unit u, unit_cost_paise c FROM batch_materials WHERE product_id IS NULL AND deleted_at IS NULL ORDER BY updated_at DESC`);
  const seen = new Set<string>(); const out: { name: string; unit: string; costPaise: number }[] = [];
  for (const r of rows) { const k = String(r.n).trim().toLowerCase(); if (seen.has(k)) continue; seen.add(k); out.push({ name: r.n as string, unit: (r.u as string) ?? '', costPaise: Number(r.c) }); }
  return out;
}
