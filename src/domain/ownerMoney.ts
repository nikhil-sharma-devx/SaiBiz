/** Pure helpers for the owner's money views. All amounts are integer paise. */

export type PayKind = 'supplier' | 'transport' | 'bill' | 'maintenance' | 'crew';
export const PAY_KIND_LABEL: Record<PayKind, string> = {
  supplier: 'Supplier bills', transport: 'Transport', bill: 'Electricity & bills', maintenance: 'Maintenance', crew: 'Crew wages',
};

export interface PayItem {
  key: string; kind: PayKind; title: string; subtitle: string;
  /** Date it must be paid by; null when there is no deadline (crew balances, unpaid repairs). */
  dueDate: string | null; amountPaise: number; href: string;
}

export type PayBucket = 'overdue' | 'soon' | 'later' | 'open';

const dayNum = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);

/** overdue = past its date; soon = due within `soonDays` (including today); later = a date further out; open = no date. */
export function payBucket(dueDate: string | null, today: string, soonDays = 7): PayBucket {
  if (!dueDate) return 'open';
  if (dueDate < today) return 'overdue';
  return dayNum(dueDate) - dayNum(today) <= soonDays ? 'soon' : 'later';
}

const ORDER: Record<PayBucket, number> = { overdue: 0, soon: 1, later: 2, open: 3 };

/** Overdue first (oldest first), then soonest due, then undated, biggest amount first inside a group. */
export function sortPayItems(items: PayItem[], today: string): PayItem[] {
  return [...items].sort((a, b) => {
    const ba = ORDER[payBucket(a.dueDate, today)]; const bb = ORDER[payBucket(b.dueDate, today)];
    if (ba !== bb) return ba - bb;
    if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
    return b.amountPaise - a.amountPaise;
  });
}

export function summarisePay(items: PayItem[], today: string, soonDays = 7) {
  const sum = (f: (i: PayItem) => boolean) => items.filter(f).reduce((a, i) => a + i.amountPaise, 0);
  const is = (b: PayBucket) => (i: PayItem) => payBucket(i.dueDate, today, soonDays) === b;
  return {
    totalPaise: sum(() => true), overduePaise: sum(is('overdue')), soonPaise: sum(is('soon')),
    overdueCount: items.filter(is('overdue')).length, soonCount: items.filter(is('soon')).length, count: items.length,
    byKind: (Object.keys(PAY_KIND_LABEL) as PayKind[]).map((k) => ({ kind: k, paise: sum((i) => i.kind === k), count: items.filter((i) => i.kind === k).length })).filter((x) => x.count > 0),
  };
}
