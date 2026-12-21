import type { Paise } from './money';

/** Transport domain: pure rules for vehicles and trip payments. All money is integer paise. */

export type VehicleType = 'truck' | 'tractor' | 'canter' | 'other';
export const VEHICLE_TYPES: { value: VehicleType; label: string }[] = [
  { value: 'truck', label: 'Truck' }, { value: 'tractor', label: 'Tractor' }, { value: 'canter', label: 'Canter' }, { value: 'other', label: 'Other' },
];
export const vehicleTypeLabel = (t: string) => VEHICLE_TYPES.find((v) => v.value === t)?.label ?? 'Vehicle';

export type OwnerType = 'own' | 'hired';
export type TripDirection = 'outward' | 'inward';
export const DIRECTION_LABEL: Record<TripDirection, string> = { outward: 'Delivery (sales)', inward: 'Incoming (purchase)' };

export type TripPayStatus = 'no_cost' | 'unpaid' | 'partial' | 'paid' | 'overdue';

/**
 * What is still to be paid for a trip. `freight` is what the transport costs us; payments are separate rows.
 * A trip with no cost is "no_cost" (nothing to pay). Overdue only when something is unpaid and the due date has passed.
 */
export function tripPayStatus(freightPaise: Paise, paidPaise: Paise, dueDate: string | null | undefined, today: string): { outstandingPaise: Paise; status: TripPayStatus; overpaidPaise: Paise } {
  if (freightPaise <= 0) return { outstandingPaise: 0, status: 'no_cost', overpaidPaise: Math.max(paidPaise, 0) };
  const out = freightPaise - paidPaise;
  if (out <= 0) return { outstandingPaise: 0, status: 'paid', overpaidPaise: -out };
  if (dueDate && dueDate < today) return { outstandingPaise: out, status: 'overdue', overpaidPaise: 0 };
  return { outstandingPaise: out, status: paidPaise > 0 ? 'partial' : 'unpaid', overpaidPaise: 0 };
}

/** "Truck · RJ14 GA 1234 · 10 Ton" */
export function vehicleLabel(v: { vehicleType: string; registrationNo?: string | null; capacityText?: string | null }): string {
  return [vehicleTypeLabel(v.vehicleType), v.registrationNo?.trim() || null, v.capacityText || null].filter(Boolean).join(' · ');
}

/** Load as a share of capacity (both in the same unit), rounded to a whole percent; null when capacity is unknown. */
export function loadPercent(loadMilli: number, capacityMilli: number): number | null {
  if (capacityMilli <= 0 || loadMilli <= 0) return null;
  return Math.round((loadMilli * 100) / capacityMilli);
}
