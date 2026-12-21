import { roundDiv, type Paise, type QtyMilli } from './money';

/** Brick costing maths. Everything is integer paise / milli-units; BigInt guards the big intermediate products. */

const big = (n: number) => BigInt(Math.trunc(n));

/** paise per 1000 units for a total in paise over `qtyMilli` (milli-units). null when there is nothing to divide by. */
export function perThousandPaise(totalPaise: Paise, qtyMilli: QtyMilli): Paise | null {
  if (qtyMilli <= 0) return null;
  // total / (qty/1000 units) * 1000 = total * 1000 * 1000 / qtyMilli, rounded half up.
  const num = big(totalPaise) * 1_000_000n;
  const den = big(qtyMilli);
  const neg = num < 0n;
  const n = neg ? -num : num;
  const q = (2n * n + den) / (2n * den);
  return Number(neg ? -q : q);
}

/** Rupees per single brick, to 3 decimals, from paise per 1000. */
export const perBrickText = (perThousand: Paise | null): string => (perThousand === null ? '—' : (perThousand / 100_000).toFixed(3));

const dayNum = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
export const daysBetweenInclusive = (from: string, to: string) => dayNum(to) - dayNum(from) + 1;

/**
 * The share of a bill that belongs to [rangeFrom, rangeTo].
 * A bill covering a period is spread evenly over its days; a bill with no period belongs wholly to its bill date.
 */
export function billShareInRange(b: { amountPaise: Paise; billDate: string; periodFrom?: string | null; periodTo?: string | null }, rangeFrom: string, rangeTo: string): Paise {
  if (!b.periodFrom || !b.periodTo || b.periodTo < b.periodFrom) return b.billDate >= rangeFrom && b.billDate <= rangeTo ? b.amountPaise : 0;
  const from = b.periodFrom > rangeFrom ? b.periodFrom : rangeFrom;
  const to = b.periodTo < rangeTo ? b.periodTo : rangeTo;
  if (to < from) return 0;
  const overlap = daysBetweenInclusive(from, to);
  const total = daysBetweenInclusive(b.periodFrom, b.periodTo);
  return overlap >= total ? b.amountPaise : roundDiv(b.amountPaise * overlap, total);
}

/** Cost of a material line: quantity (milli) x unit cost (paise per whole unit). */
export const materialCostPaise = (quantityMilli: QtyMilli, unitCostPaise: Paise): Paise => roundDiv(quantityMilli * unitCostPaise, 1000);

/** Every cost a brick plant has. The user picks which ones go into the price of a brick. */
export type CostKey = 'materials' | 'labour' | 'loading' | 'electricity' | 'freight' | 'maintenance' | 'other';
export const COST_KEYS: { key: CostKey; label: string; hint: string; defaultOn: boolean }[] = [
  { key: 'materials', label: 'Materials', hint: 'Fly ash, lime, cement, sand…', defaultOn: true },
  { key: 'labour', label: 'Labour for making bricks', hint: 'Brick-making pay from the crews', defaultOn: true },
  { key: 'electricity', label: 'Electricity', hint: 'Share of the bills for these days', defaultOn: true },
  { key: 'maintenance', label: 'Maintenance & repairs', hint: 'Machines, spares, engineer visits', defaultOn: true },
  { key: 'loading', label: 'Loading / unloading labour', hint: 'Paid to the crews for moving bricks', defaultOn: false },
  { key: 'freight', label: 'Transport (all trips)', hint: 'Freight on deliveries and on incoming material', defaultOn: false },
  { key: 'other', label: 'Other expenses', hint: 'Everything entered under Expenses', defaultOn: false },
];

export interface CostingResult {
  totalPaise: Paise;
  costPerThousand: Paise | null;
  marginPerThousand: Paise | null;
  marginPercent: number | null;
  /** Every cost with its per-1000 figure, and whether the user included it. */
  parts: { key: CostKey; paise: Paise; perThousand: Paise | null; included: boolean }[];
}

/**
 * Price of a brick from the costs the user chose, over the bricks made (or the quantity they typed).
 * Profit = selling price per 1000 minus that cost per 1000.
 */
export function computeCosting(i: { costs: Record<CostKey, Paise>; include: CostKey[]; bricksMilli: QtyMilli; sellPerThousand: Paise | null }): CostingResult {
  const on = new Set(i.include);
  const totalPaise = COST_KEYS.reduce((a, c) => a + (on.has(c.key) ? i.costs[c.key] ?? 0 : 0), 0);
  const costPerThousand = perThousandPaise(totalPaise, i.bricksMilli);
  const marginPerThousand = costPerThousand !== null && i.sellPerThousand !== null ? i.sellPerThousand - costPerThousand : null;
  const marginPercent = marginPerThousand !== null && i.sellPerThousand ? Math.round((marginPerThousand * 1000) / i.sellPerThousand) / 10 : null;
  return {
    totalPaise, costPerThousand, marginPerThousand, marginPercent,
    parts: COST_KEYS.map((c) => ({ key: c.key, paise: i.costs[c.key] ?? 0, perThousand: perThousandPaise(i.costs[c.key] ?? 0, i.bricksMilli), included: on.has(c.key) })),
  };
}

/** Average burn per day for money spent over a range (whole paise per day). */
export const burnPerDay = (totalPaise: Paise, from: string, to: string): Paise => (to < from ? 0 : roundDiv(totalPaise, daysBetweenInclusive(from, to)));
