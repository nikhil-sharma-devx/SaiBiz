import { financialYearOf, financialYearRange } from '@/domain/invoiceNumber';

export type RangePreset =
  | 'today' | 'yesterday' | 'this_week' | 'last_week' | 'this_month' | 'last_month'
  | 'last_2_months' | 'last_3_months' | 'this_fy' | 'last_fy' | 'custom';

export interface DateRange { from: string; to: string }

const iso = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
const parse = (s: string) => { const [y, m, d] = s.split('-').map(Number) as [number, number, number]; return new Date(Date.UTC(y, m - 1, d)); };
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);
const monthStart = (y: number, m: number) => new Date(Date.UTC(y, m, 1));
const monthEnd = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0));

/** All dates are plain YYYY-MM-DD strings (no timezone drift). Weeks start on Monday. */
export function resolveRange(preset: RangePreset, today: string, custom?: DateRange): DateRange {
  const t = parse(today);
  const y = t.getUTCFullYear(), m = t.getUTCMonth();
  switch (preset) {
    case 'today': return { from: today, to: today };
    case 'yesterday': { const d = iso(addDays(t, -1)); return { from: d, to: d }; }
    case 'this_week': { const dow = (t.getUTCDay() + 6) % 7; const s = addDays(t, -dow); return { from: iso(s), to: iso(addDays(s, 6)) }; }
    case 'last_week': { const dow = (t.getUTCDay() + 6) % 7; const s = addDays(t, -dow - 7); return { from: iso(s), to: iso(addDays(s, 6)) }; }
    case 'this_month': return { from: iso(monthStart(y, m)), to: iso(monthEnd(y, m)) };
    case 'last_month': return { from: iso(monthStart(y, m - 1)), to: iso(monthEnd(y, m - 1)) };
    case 'last_2_months': return { from: iso(monthStart(y, m - 2)), to: iso(monthEnd(y, m - 1)) }; // two full previous months
    case 'last_3_months': return { from: iso(monthStart(y, m - 3)), to: iso(monthEnd(y, m - 1)) };
    case 'this_fy': { const r = financialYearRange(financialYearOf(today)); return r; }
    case 'last_fy': {
      const cur = financialYearOf(today);
      const start = Number(cur.slice(0, 4)) - 1;
      return financialYearRange(`${start}-${String((start + 1) % 100).padStart(2, '0')}`);
    }
    case 'custom':
      if (!custom) throw new Error('Custom range requires from/to');
      if (custom.from > custom.to) throw new Error('"From" date must be on or before "To" date');
      return custom;
  }
}

export const PRESET_LABELS: Record<RangePreset, string> = {
  today: 'Today', yesterday: 'Yesterday', this_week: 'Current week', last_week: 'Previous week',
  this_month: 'Current month', last_month: 'Previous month', last_2_months: 'Last 2 months',
  last_3_months: 'Last 3 months', this_fy: 'Current financial year', last_fy: 'Previous financial year', custom: 'Custom range',
};
