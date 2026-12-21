import type { Db, Row } from '@/db/types';
import { decodeRow, type Plain } from '@/db/rowStore';
import { milliToDecimal } from '@/domain/money';
import { tripPayStatus, type TripPayStatus } from '@/domain/transport';

/** Read-only transport queries. What is owed is always derived from freight minus payments. */

export interface VehicleRow {
  id: string; vehicleType: string; registrationNo: string | null; capacityMilli: number; capacityUnit: string; ownerType: 'own' | 'hired';
  transporterName: string | null; transporterPhone: string | null; isActive: boolean; notes: string | null; capacityText: string | null; trips: number;
}

export async function listVehicles(db: Db, includeInactive = true): Promise<VehicleRow[]> {
  const rows = await db.all<Row>(
    `SELECT v.*, (SELECT COUNT(*) FROM transport_trips t WHERE t.vehicle_id=v.id AND t.deleted_at IS NULL) AS trips
       FROM vehicles v WHERE v.deleted_at IS NULL ${includeInactive ? '' : 'AND v.is_active=1'} ORDER BY v.is_active DESC, v.owner_type, v.registration_no COLLATE NOCASE`);
  return rows.map((r) => {
    const x = decodeRow('vehicles', r);
    const cap = Number(x.capacity_milli);
    return {
      id: x.id as string, vehicleType: x.vehicle_type as string, registrationNo: (x.registration_no as string) ?? null, capacityMilli: cap, capacityUnit: x.capacity_unit as string,
      ownerType: x.owner_type === 'hired' ? 'hired' : 'own', transporterName: (x.transporter_name as string) ?? null, transporterPhone: (x.transporter_phone as string) ?? null,
      isActive: !!x.is_active, notes: (x.notes as string) ?? null, capacityText: cap > 0 ? `${milliToDecimal(cap)} ${String(x.capacity_unit)}` : null, trips: Number(r.trips ?? 0),
    };
  });
}

export async function getVehicle(db: Db, id: string): Promise<VehicleRow | null> {
  return (await listVehicles(db)).find((v) => v.id === id) ?? null;
}

export interface TripRow {
  id: string; date: string; direction: 'outward' | 'inward'; vehicleId: string | null; vehicleLabel: string | null; driverName: string | null;
  invoiceId: string | null; purchaseId: string | null; partyName: string | null; fromPlace: string | null; toPlace: string | null;
  productId: string | null; productName: string | null; quantityMilli: number; unit: string | null; freightPaise: number; dueDate: string | null;
  hasBill: boolean; billNo: string | null; syncInventory: boolean; notes: string | null;
  paidPaise: number; outstandingPaise: number; status: TripPayStatus; transporter: string | null;
}

const tripOf = (r: Row, today: string): TripRow => {
  const x = decodeRow('transport_trips', r);
  const paid = Number(r.paid ?? 0);
  const { outstandingPaise, status } = tripPayStatus(Number(x.freight_paise), paid, x.due_date as string | null, today);
  return {
    id: x.id as string, date: x.trip_date as string, direction: x.direction === 'inward' ? 'inward' : 'outward', vehicleId: (x.vehicle_id as string) ?? null,
    vehicleLabel: (x.vehicle_label as string) ?? null, driverName: (x.driver_name as string) ?? null, invoiceId: (x.invoice_id as string) ?? null, purchaseId: (x.purchase_id as string) ?? null,
    partyName: (x.party_name as string) ?? null, fromPlace: (x.from_place as string) ?? null, toPlace: (x.to_place as string) ?? null, productId: (x.product_id as string) ?? null,
    productName: (x.product_name as string) ?? null, quantityMilli: Number(x.quantity_milli), unit: (x.unit as string) ?? null, freightPaise: Number(x.freight_paise),
    dueDate: (x.due_date as string) ?? null, hasBill: !!x.has_bill, billNo: (x.bill_no as string) ?? null, syncInventory: !!x.sync_inventory, notes: (x.notes as string) ?? null,
    paidPaise: paid, outstandingPaise, status, transporter: (r.transporter as string) ?? null,
  };
};

export interface TripFilter { from?: string; to?: string; vehicleId?: string; direction?: 'outward' | 'inward'; status?: 'all' | 'unpaid' | 'paid'; transporter?: string }

export async function listTrips(db: Db, today: string, f: TripFilter = {}): Promise<TripRow[]> {
  const args: string[] = [];
  const where = ['t.deleted_at IS NULL'];
  if (f.from) { where.push('t.trip_date >= ?'); args.push(f.from); }
  if (f.to) { where.push('t.trip_date <= ?'); args.push(f.to); }
  if (f.vehicleId) { where.push('t.vehicle_id = ?'); args.push(f.vehicleId); }
  if (f.direction) { where.push('t.direction = ?'); args.push(f.direction); }
  if (f.transporter) { where.push('v.transporter_name = ?'); args.push(f.transporter); }
  const rows = await db.all<Row>(
    `SELECT t.*, v.transporter_name AS transporter,
            (SELECT SUM(p.amount_paise) FROM transport_payments p WHERE p.trip_id=t.id AND p.deleted_at IS NULL) AS paid
       FROM transport_trips t LEFT JOIN vehicles v ON v.id = t.vehicle_id
      WHERE ${where.join(' AND ')} ORDER BY t.trip_date DESC, t.created_at DESC`, args);
  const all = rows.map((r) => tripOf(r, today));
  if (f.status === 'unpaid') return all.filter((t) => t.outstandingPaise > 0);
  if (f.status === 'paid') return all.filter((t) => t.status === 'paid' || t.status === 'no_cost');
  return all;
}

export interface TripDetail {
  trip: TripRow;
  payments: { id: string; date: string; amountPaise: number; method: string; reference: string | null; notes: string | null }[];
  labour: { id: string; date: string; groupName: string; activity: string; quantityMilli: number; unit: string; costPaise: number }[];
  labourCostPaise: number;
}

export async function getTripDetail(db: Db, id: string, today: string): Promise<TripDetail | null> {
  const rows = await db.all<Row>(
    `SELECT t.*, v.transporter_name AS transporter,
            (SELECT SUM(p.amount_paise) FROM transport_payments p WHERE p.trip_id=t.id AND p.deleted_at IS NULL) AS paid
       FROM transport_trips t LEFT JOIN vehicles v ON v.id = t.vehicle_id WHERE t.id=? AND t.deleted_at IS NULL`, [id]);
  if (!rows[0]) return null;
  const pays = await db.all<Row>(`SELECT * FROM transport_payments WHERE trip_id=? AND deleted_at IS NULL ORDER BY payment_date, created_at`, [id]);
  const lab = await db.all<Row>(
    `SELECT e.id, e.entry_date, e.activity, e.quantity_milli, e.unit, e.cost_paise, g.name AS gname FROM production_entries e JOIN labour_groups g ON g.id=e.group_id
      WHERE e.trip_id=? AND e.deleted_at IS NULL ORDER BY e.entry_date`, [id]);
  const labour = lab.map((r) => ({ id: r.id as string, date: r.entry_date as string, groupName: r.gname as string, activity: r.activity as string, quantityMilli: Number(r.quantity_milli), unit: r.unit as string, costPaise: Number(r.cost_paise) }));
  return {
    trip: tripOf(rows[0], today),
    payments: pays.map((p) => ({ id: p.id as string, date: p.payment_date as string, amountPaise: Number(p.amount_paise), method: p.method as string, reference: (p.reference as string) ?? null, notes: (p.notes as string) ?? null })),
    labour, labourCostPaise: labour.reduce((a, l) => a + l.costPaise, 0),
  };
}

export interface TransportSummary {
  tripCount: number; freightPaise: number; paidPaise: number; outstandingPaise: number; overduePaise: number;
  /** Owed per transporter (hired vehicles) and for trips with no vehicle, biggest first. */
  byTransporter: { name: string; trips: number; freightPaise: number; paidPaise: number; outstandingPaise: number }[];
}

export async function transportSummary(db: Db, today: string, range: { from?: string; to?: string } = {}): Promise<TransportSummary> {
  const trips = await listTrips(db, today, range);
  const by = new Map<string, TransportSummary['byTransporter'][number]>();
  let overdue = 0;
  for (const t of trips) {
    if (t.outstandingPaise > 0 && t.status === 'overdue') overdue += t.outstandingPaise;
    const name = t.transporter ?? (t.vehicleId ? 'Own vehicles' : 'No vehicle selected');
    const e = by.get(name) ?? { name, trips: 0, freightPaise: 0, paidPaise: 0, outstandingPaise: 0 };
    e.trips++; e.freightPaise += t.freightPaise; e.paidPaise += t.paidPaise; e.outstandingPaise += t.outstandingPaise;
    by.set(name, e);
  }
  const sum = (k: 'freightPaise' | 'paidPaise' | 'outstandingPaise') => trips.reduce((a, t) => a + t[k], 0);
  return {
    tripCount: trips.length, freightPaise: sum('freightPaise'), paidPaise: sum('paidPaise'), outstandingPaise: sum('outstandingPaise'), overduePaise: overdue,
    byTransporter: [...by.values()].sort((a, b) => b.outstandingPaise - a.outstandingPaise),
  };
}

/** Invoices / purchase bills that can be linked to a trip (newest first, small list for a picker). */
export async function linkableInvoices(db: Db): Promise<Plain[]> {
  return (await db.all<Row>(`SELECT id, invoice_number, buyer_name, invoice_date, status FROM invoices WHERE deleted_at IS NULL AND status IN ('issued','draft') ORDER BY invoice_date DESC, created_at DESC LIMIT 200`)) as unknown as Plain[];
}
export async function linkablePurchases(db: Db): Promise<Plain[]> {
  return (await db.all<Row>(`SELECT id, supplier_invoice_no, supplier_name, purchase_date, status FROM purchases WHERE deleted_at IS NULL AND status IN ('finalized','draft') ORDER BY purchase_date DESC, created_at DESC LIMIT 200`)) as unknown as Plain[];
}
