import { roundDiv, type Paise, type QtyMilli } from './money';

/**
 * Production-based labour money. All integer arithmetic.
 *   cost    = quantity x rate per unit        (rate is paise per whole unit, quantity is milli-units)
 *   balance = total earned - total paid       (positive = we owe, negative = advance)
 * Attendance never enters these formulas.
 */

export const productionCostPaise = (quantityMilli: QtyMilli, ratePaise: Paise): Paise => roundDiv(quantityMilli * ratePaise, 1000);

export type BalanceStatus = 'pending' | 'settled' | 'advance';
export const balanceStatus = (balancePaise: Paise): BalanceStatus => (balancePaise > 0 ? 'pending' : balancePaise < 0 ? 'advance' : 'settled');

export type PaymentType = 'advance' | 'partial' | 'regular' | 'settlement';
export const PAYMENT_TYPES: PaymentType[] = ['advance', 'partial', 'regular', 'settlement'];

export interface LedgerSource {
  id: string;
  date: string; // YYYY-MM-DD
  createdAt: string;
  amountPaise: Paise;
  description: string;
}

export interface LedgerRow {
  kind: 'production' | 'payment';
  id: string;
  date: string;
  description: string;
  earnedPaise: Paise;
  paidPaise: Paise;
  /** Running balance after this row (earned - paid so far). Negative = advance. */
  balancePaise: Paise;
}

export interface LedgerTotals {
  earnedPaise: Paise;
  paidPaise: Paise;
  balancePaise: Paise;
  pendingPaise: Paise;
  advancePaise: Paise;
  lastPaymentDate: string | null;
  status: BalanceStatus;
}

/** Chronological ledger with a running balance. Back-dated entries slot into the right place and later rows recalculate. */
export function buildLedger(production: LedgerSource[], payments: LedgerSource[]): { rows: LedgerRow[]; totals: LedgerTotals } {
  const all = [
    ...production.map((p) => ({ kind: 'production' as const, ...p })),
    ...payments.map((p) => ({ kind: 'payment' as const, ...p })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

  let balance = 0;
  let earned = 0;
  let paid = 0;
  let lastPaymentDate: string | null = null;
  const rows: LedgerRow[] = all.map((e) => {
    if (e.kind === 'production') { earned += e.amountPaise; balance += e.amountPaise; }
    else { paid += e.amountPaise; balance -= e.amountPaise; if (!lastPaymentDate || e.date > lastPaymentDate) lastPaymentDate = e.date; }
    return {
      kind: e.kind, id: e.id, date: e.date, description: e.description,
      earnedPaise: e.kind === 'production' ? e.amountPaise : 0, paidPaise: e.kind === 'payment' ? e.amountPaise : 0, balancePaise: balance,
    };
  });
  return {
    rows,
    totals: {
      earnedPaise: earned, paidPaise: paid, balancePaise: balance, pendingPaise: Math.max(balance, 0), advancePaise: Math.max(-balance, 0),
      lastPaymentDate, status: balanceStatus(balance),
    },
  };
}

// ------------------------------------------------------------------ date helpers (plain YYYY-MM-DD, no timezones)
const toUtc = (s: string) => { const [y, m, d] = s.split('-').map(Number) as [number, number, number]; return new Date(Date.UTC(y, m - 1, d)); };
const fromUtc = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
export const addDaysIso = (s: string, n: number) => fromUtc(new Date(toUtc(s).getTime() + n * 86400000));
/** Monday of the week containing the date. */
export const weekStartIso = (s: string) => addDaysIso(s, -((toUtc(s).getUTCDay() + 6) % 7));
export const monthKey = (s: string) => s.slice(0, 7);
