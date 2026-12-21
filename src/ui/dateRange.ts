import { addDaysIso } from '@/domain/labourLedger';

export type RangeKey = 'month' | 'last' | 'days30' | 'custom';
export const RANGE_OPTIONS: { value: RangeKey; label: string }[] = [
  { value: 'month', label: 'This month' }, { value: 'last', label: 'Last month' }, { value: 'days30', label: '30 days' }, { value: 'custom', label: 'Custom' },
];

const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** [from, to] in ISO for a preset, relative to `today`. */
export function presetRange(key: Exclude<RangeKey, 'custom'>, today: string): { from: string; to: string } {
  const y = Number(today.slice(0, 4)); const m = Number(today.slice(5, 7));
  if (key === 'month') return { from: `${y}-${pad(m)}-01`, to: today };
  if (key === 'last') { const py = m === 1 ? y - 1 : y; const pm = m === 1 ? 12 : m - 1; return { from: `${py}-${pad(pm)}-01`, to: `${py}-${pad(pm)}-${pad(lastDay(py, pm))}` }; }
  return { from: addDaysIso(today, -29), to: today };
}
