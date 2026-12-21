import { getRow, restoreRow, saveRow, softDeleteRow, type Plain, type StoreEnv } from '@/db/rowStore';
import type { Row } from '@/db/types';
import { formatINR, milliToDecimal, parseQtyToMilli, parseRupeesToPaise } from '@/domain/money';
import { vehicleLabel, vehicleTypeLabel, type OwnerType, type TripDirection, type VehicleType } from '@/domain/transport';
import { getOpsSettings } from './opsSettings';
import { assertCanRemove, ensureTracked, findBySourceKey, StockError, syncSourcedMovement } from './stockService';

/**
 * Transport tracking. A trip is OUR OWN record of a vehicle moving goods (a delivery to a customer or material coming in).
 * It never uses the invoice book, and many transporters give no bill at all: `has_bill` / `bill_no` are optional notes.
 * Cost (freight) and its payments are tracked separately so part payments and later payment dates are exact.
 */

export class TransportError extends Error {}

const nz = (s?: string | null) => (s && s.trim() ? s.trim() : null);
const isoDate = /^\d{4}-\d{2}-\d{2}$/;

// ------------------------------------------------------------------ vehicles
export interface VehicleInput {
  vehicleType: VehicleType; registrationNo?: string; capacity?: string; capacityUnit?: string;
  ownerType: OwnerType; transporterName?: string; transporterPhone?: string; isActive?: boolean; notes?: string;
}

export async function saveVehicle(env: StoreEnv, v: VehicleInput, id?: string): Promise<Plain> {
  if (!['truck', 'tractor', 'canter', 'other'].includes(v.vehicleType)) throw new TransportError('Choose the vehicle type');
  if (v.ownerType !== 'own' && v.ownerType !== 'hired') throw new TransportError('Choose who owns the vehicle');
  if (v.ownerType === 'hired' && !nz(v.transporterName)) throw new TransportError('Enter the transporter or owner name for a hired vehicle');
  const cap = v.capacity?.trim() ? parseQtyToMilli(v.capacity) : 0;
  if (cap === null || cap < 0) throw new TransportError('Enter a valid capacity');
  const unit = nz(v.capacityUnit) ?? 'Ton';
  const reg = nz(v.registrationNo)?.toUpperCase() ?? null;
  if (reg) {
    const dup = await env.db.first<Row>(`SELECT id FROM vehicles WHERE registration_no=? AND deleted_at IS NULL AND id<>?`, [reg, id ?? '']);
    if (dup) throw new TransportError('A vehicle with this number is already saved');
  }
  return saveRow(env, 'vehicles', {
    id, vehicle_type: v.vehicleType, registration_no: reg, capacity_milli: cap, capacity_unit: unit, owner_type: v.ownerType,
    transporter_name: nz(v.transporterName), transporter_phone: nz(v.transporterPhone), is_active: v.isActive ?? true, notes: nz(v.notes),
  });
}

export const setVehicleActive = (env: StoreEnv, id: string, active: boolean) => saveRow(env, 'vehicles', { id, is_active: active });
export const deleteVehicle = (env: StoreEnv, id: string) => softDeleteRow(env, 'vehicles', id);
export const restoreVehicle = (env: StoreEnv, id: string) => restoreRow(env, 'vehicles', id);

// ------------------------------------------------------------------ trips
export interface TripInput {
  id?: string;
  date: string;
  direction: TripDirection;
  vehicleId?: string | null;
  driverName?: string;
  /** Link to a sales invoice (outward) or purchase bill (inward). Stock is then handled by that document, never by the trip. */
  invoiceId?: string | null;
  purchaseId?: string | null;
  partyName?: string;
  fromPlace?: string;
  toPlace?: string;
  productId?: string | null;
  productName?: string;
  quantity?: string;
  unit?: string;
  /** What the transport costs us, ₹. Blank = 0 (own vehicle, or not decided yet). */
  freight?: string;
  dueDate?: string;
  hasBill?: boolean;
  billNo?: string;
  /** Move stock for this trip. Only applies to standalone trips; default = the "transport links inventory" setting. */
  syncInventory?: boolean;
  notes?: string;
}

async function vehicleSnapshot(env: StoreEnv, vehicleId: string): Promise<string> {
  const v = await getRow(env.db, 'vehicles', vehicleId);
  if (!v || v.deleted_at) throw new TransportError('Vehicle not found');
  const cap = Number(v.capacity_milli) > 0 ? `${milliToDecimal(Number(v.capacity_milli))} ${String(v.capacity_unit)}` : null;
  const base = vehicleLabel({ vehicleType: String(v.vehicle_type), registrationNo: v.registration_no as string | null, capacityText: cap });
  return v.owner_type === 'hired' && v.transporter_name ? `${base} · ${String(v.transporter_name)}` : base;
}

export function wantsTripStock(t: Plain): boolean {
  return !!t.sync_inventory && !!t.product_id && Number(t.quantity_milli) > 0 && !t.invoice_id && !t.purchase_id && !t.deleted_at;
}

/** Keep the stock movement for a trip in step with the trip (create, change, or remove). Call inside a transaction. */
async function syncTripStock(env: StoreEnv, trip: Plain): Promise<void> {
  const key = `trip:${trip.id as string}`;
  const label = String(trip.product_name ?? 'this product');
  try {
    if (!wantsTripStock(trip)) { await syncSourcedMovement(env, key, null, label); return; }
    await ensureTracked(env, trip.product_id as string);
    const outward = trip.direction === 'outward';
    const qty = Number(trip.quantity_milli);
    if (outward) {
      // Stock leaving: only the extra beyond what this trip already took out needs to be available.
      const had = await findBySourceKey(env.db, key);
      const already = had && had.product_id === trip.product_id ? -Number(had.quantity_milli) : 0;
      await assertCanRemove(env, trip.product_id as string, qty - already, label);
    }
    await syncSourcedMovement(env, key, {
      productId: trip.product_id as string, type: outward ? 'sale' : 'purchase', quantityMilli: outward ? -qty : qty, date: String(trip.trip_date),
      notes: `Transport · ${String(trip.vehicle_label ?? 'trip')}`,
    }, label);
  } catch (e) { if (e instanceof StockError) throw new TransportError(e.message); throw e; }
}

export async function saveTrip(env: StoreEnv, p: TripInput): Promise<Plain> {
  if (!isoDate.test(p.date)) throw new TransportError('Pick a valid trip date');
  if (p.direction !== 'outward' && p.direction !== 'inward') throw new TransportError('Choose delivery or incoming');
  if (p.dueDate && !isoDate.test(p.dueDate)) throw new TransportError('Payment due date is invalid');
  const qty = p.quantity?.trim() ? parseQtyToMilli(p.quantity) : 0;
  if (qty === null || qty < 0) throw new TransportError('Enter a valid quantity');
  const freight = p.freight?.trim() ? parseRupeesToPaise(p.freight) : 0;
  if (freight === null || freight < 0) throw new TransportError('Enter a valid transport cost');
  if (p.invoiceId && p.purchaseId) throw new TransportError('A trip links to an invoice or a purchase bill, not both');
  if (p.invoiceId && p.direction !== 'outward') throw new TransportError('Only a delivery can be linked to a sales invoice');
  if (p.purchaseId && p.direction !== 'inward') throw new TransportError('Only an incoming trip can be linked to a purchase bill');

  return env.db.transaction(async () => {
    const existing = p.id ? await getRow(env.db, 'transport_trips', p.id) : null;
    if (p.id && (!existing || existing.deleted_at)) throw new TransportError('Trip not found');

    let party = nz(p.partyName);
    if (p.invoiceId) {
      const inv = await getRow(env.db, 'invoices', p.invoiceId);
      if (!inv || inv.deleted_at) throw new TransportError('Invoice not found');
      party = party ?? nz(String(inv.buyer_name ?? ''));
    }
    if (p.purchaseId) {
      const pu = await getRow(env.db, 'purchases', p.purchaseId);
      if (!pu || pu.deleted_at) throw new TransportError('Purchase bill not found');
      party = party ?? nz(String(pu.supplier_name ?? ''));
    }
    let productName = nz(p.productName);
    if (p.productId) {
      const prod = await getRow(env.db, 'products', p.productId);
      if (!prod || prod.deleted_at) throw new TransportError('Product not found');
      productName = String(prod.name);
    }
    const label = p.vehicleId ? await vehicleSnapshot(env, p.vehicleId) : (existing?.vehicle_label as string | null) ?? null;
    const ops = await getOpsSettings(env.db);
    const standalone = !p.invoiceId && !p.purchaseId;
    const syncInventory = standalone && (p.syncInventory ?? ops.linkTransport);

    // Payments can never exceed the cost: lowering the cost below what is already paid is refused.
    if (existing) {
      const paid = await paidFor(env, existing.id as string);
      if (freight > 0 && paid > freight) throw new TransportError('The cost cannot be lower than the amount already paid. Void a payment first.');
      if (freight === 0 && paid > 0) throw new TransportError('This trip already has payments, so its cost cannot be zero. Void the payments first.');
    }

    const row = await saveRow(env, 'transport_trips', {
      id: p.id, trip_date: p.date, direction: p.direction, vehicle_id: p.vehicleId ?? null, vehicle_label: label, driver_name: nz(p.driverName),
      invoice_id: p.invoiceId ?? null, purchase_id: p.purchaseId ?? null, party_name: party, from_place: nz(p.fromPlace), to_place: nz(p.toPlace),
      product_id: p.productId ?? null, product_name: productName, quantity_milli: qty, unit: nz(p.unit), freight_paise: freight,
      due_date: nz(p.dueDate), has_bill: !!p.hasBill, bill_no: p.hasBill ? nz(p.billNo) : null, sync_inventory: syncInventory, notes: nz(p.notes),
    }, { inTx: true });
    await syncTripStock(env, row);
    return row;
  });
}

async function paidFor(env: StoreEnv, tripId: string): Promise<number> {
  const r = await env.db.first<{ s: number | null }>(`SELECT SUM(amount_paise) AS s FROM transport_payments WHERE trip_id=? AND deleted_at IS NULL`, [tripId]);
  return Number(r?.s ?? 0);
}

/** Soft delete the trip with its payments and any stock movement it made. */
export async function deleteTrip(env: StoreEnv, id: string): Promise<true> {
  await env.db.transaction(async () => {
    const t = await getRow(env.db, 'transport_trips', id);
    if (!t || t.deleted_at) throw new TransportError('Trip not found');
    const now = env.clock.now();
    for (const p of await env.db.all<Row>(`SELECT id FROM transport_payments WHERE trip_id=? AND deleted_at IS NULL`, [id])) {
      await saveRow(env, 'transport_payments', { id: p.id, deleted_at: now }, { inTx: true });
    }
    await syncTripStock(env, { ...t, deleted_at: now });
    await saveRow(env, 'transport_trips', { id, deleted_at: now }, { inTx: true });
    // Labour entries that pointed at this trip simply lose the link; their money is unaffected.
    for (const e of await env.db.all<Row>(`SELECT id FROM production_entries WHERE trip_id=? AND deleted_at IS NULL`, [id])) {
      await saveRow(env, 'production_entries', { id: e.id, trip_id: null }, { inTx: true });
    }
  });
  return true;
}

/** Undo of `deleteTrip` (payments removed with it come back; the stock movement is re-posted from the trip). */
export async function restoreTrip(env: StoreEnv, id: string): Promise<true> {
  await env.db.transaction(async () => {
    const t = await getRow(env.db, 'transport_trips', id);
    if (!t || !t.deleted_at) throw new TransportError('Trip not found');
    const stamp = t.deleted_at as string;
    for (const p of await env.db.all<Row>(`SELECT id FROM transport_payments WHERE trip_id=? AND deleted_at=?`, [id, stamp])) {
      await restoreRow(env, 'transport_payments', p.id as string, { inTx: true });
    }
    await restoreRow(env, 'transport_trips', id, { inTx: true });
    await syncTripStock(env, { ...t, deleted_at: null });
  });
  return true;
}

// ------------------------------------------------------------------ payments
export interface TripPaymentInput { tripId: string; date: string; amount: string; method?: string; reference?: string; notes?: string }

export async function recordTripPayment(env: StoreEnv, p: TripPaymentInput): Promise<Plain> {
  if (!isoDate.test(p.date)) throw new TransportError('Pick a valid payment date');
  const amount = parseRupeesToPaise(p.amount);
  if (amount === null || amount <= 0) throw new TransportError('Enter the amount paid (more than zero)');
  return env.db.transaction(async () => {
    const t = await getRow(env.db, 'transport_trips', p.tripId);
    if (!t || t.deleted_at) throw new TransportError('Trip not found');
    const freight = Number(t.freight_paise);
    if (freight <= 0) throw new TransportError('Enter the transport cost on the trip before recording a payment');
    const outstanding = freight - (await paidFor(env, p.tripId));
    if (amount > outstanding) throw new TransportError(`That is more than the balance: ${formatINR(outstanding)} is still to pay.`);
    return saveRow(env, 'transport_payments', {
      trip_id: p.tripId, payment_date: p.date, amount_paise: amount, method: nz(p.method) ?? 'Cash', reference: nz(p.reference), notes: nz(p.notes),
    }, { inTx: true });
  });
}

export async function voidTripPayment(env: StoreEnv, id: string): Promise<true> {
  const x = await getRow(env.db, 'transport_payments', id);
  if (!x || x.deleted_at) throw new TransportError('Payment not found');
  await saveRow(env, 'transport_payments', { id, deleted_at: env.clock.now() });
  return true;
}

export async function restoreTripPayment(env: StoreEnv, id: string): Promise<true> {
  await env.db.transaction(async () => {
    const x = await getRow(env.db, 'transport_payments', id);
    if (!x || !x.deleted_at) throw new TransportError('Payment not found');
    const t = await getRow(env.db, 'transport_trips', x.trip_id as string);
    if (!t || t.deleted_at) throw new TransportError('The trip for this payment no longer exists');
    if ((await paidFor(env, x.trip_id as string)) + Number(x.amount_paise) > Number(t.freight_paise)) throw new TransportError('Restoring this payment would pay more than the transport cost');
    await restoreRow(env, 'transport_payments', id, { inTx: true });
  });
  return true;
}

export { vehicleTypeLabel };
