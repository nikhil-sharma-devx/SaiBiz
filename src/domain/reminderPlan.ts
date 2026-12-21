import { formatINR } from './money';
import { PAY_KIND_LABEL, payBucket, type PayItem } from './ownerMoney';

export interface PlannedReminder { at: Date; title: string; body: string }

/** Local time on an ISO day at `hour`:00. */
const at = (iso: string, hour: number) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)), hour, 0, 0, 0);
const addDays = (iso: string, n: number) => { const d = new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)) + n)); return d.toISOString().slice(0, 10); };

const what = (items: PayItem[]) => {
  const kinds = [...new Set(items.map((i) => PAY_KIND_LABEL[i.kind]))];
  return kinds.length > 2 ? `${kinds.slice(0, 2).join(', ')} and more` : kinds.join(' and ');
};

/**
 * Which phone reminders to schedule. One at 9 am on every day something falls due (within the horizon), and one every morning
 * while anything is overdue. Items with no deadline (crew wages, unpaid repairs) never trigger a reminder.
 * `today` is the local calendar day of `now`.
 */
export function planReminders(items: PayItem[], now: Date, today: string, opts: { hour?: number; horizonDays?: number; max?: number } = {}): PlannedReminder[] {
  const hour = opts.hour ?? 9; const horizon = addDays(today, opts.horizonDays ?? 30); const max = opts.max ?? 40;
  const out: PlannedReminder[] = [];

  const overdue = items.filter((i) => payBucket(i.dueDate, today) === 'overdue');
  if (overdue.length > 0) {
    const total = overdue.reduce((a, i) => a + i.amountPaise, 0);
    // The next 9 am that is still in the future, then every following morning while the list is long enough to matter.
    let day = today;
    if (at(day, hour) <= now) day = addDays(day, 1);
    for (let n = 0; n < 7; n++) {
      out.push({ at: at(addDays(day, n), hour), title: 'Payments overdue', body: `${overdue.length} overdue · ${formatINR(total, false)} (${what(overdue)}). Tap to see what to pay.` });
    }
  }

  const byDate = new Map<string, PayItem[]>();
  for (const i of items) if (i.dueDate && i.dueDate >= today && i.dueDate <= horizon) byDate.set(i.dueDate, [...(byDate.get(i.dueDate) ?? []), i]);
  for (const [date, list] of [...byDate.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const when = at(date, hour);
    if (when <= now) continue;
    const total = list.reduce((a, i) => a + i.amountPaise, 0);
    out.push({ at: when, title: 'Payments due today', body: `${list.length} due · ${formatINR(total, false)} (${what(list)}).` });
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, max);
}
