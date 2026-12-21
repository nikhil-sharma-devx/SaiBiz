import { planReminders } from '../reminderPlan';
import type { PayItem } from '../ownerMoney';

const item = (o: Partial<PayItem>): PayItem => ({ key: 'k', kind: 'bill', title: 't', subtitle: '', dueDate: null, amountPaise: 100_000, href: '/x', ...o });
const at = (y: number, m: number, d: number, h = 9) => new Date(y, m - 1, d, h, 0, 0, 0);
const hhmm = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${d.getHours()}:00`;

describe('payment reminder plan', () => {
  const now = new Date(2026, 11, 22, 8, 0, 0); // 22 Dec, 8 am
  it('one 9 am reminder per due day, with the count and total', () => {
    const plan = planReminders([item({ dueDate: '2026-12-24', amountPaise: 300_000 }), item({ dueDate: '2026-12-24', kind: 'transport', amountPaise: 200_000 }), item({ dueDate: '2026-12-28' })], now, '2026-12-22');
    expect(plan.map((p) => hhmm(p.at))).toEqual(['2026-12-24 9:00', '2026-12-28 9:00']);
    expect(plan[0]).toMatchObject({ title: 'Payments due today' });
    expect(plan[0]!.body).toContain('2 due');
    expect(plan[0]!.body).toContain('5,000');
  });
  it('overdue items get a morning reminder starting at the next 9 am (today if it is still before 9, otherwise tomorrow)', () => {
    const items = [item({ dueDate: '2026-12-10', amountPaise: 500_000 })];
    const early = planReminders(items, now, '2026-12-22');
    expect(hhmm(early[0]!.at)).toBe('2026-12-22 9:00');
    expect(early).toHaveLength(7);
    expect(early[0]).toMatchObject({ title: 'Payments overdue' });
    const late = planReminders(items, new Date(2026, 11, 22, 10, 0, 0), '2026-12-22');
    expect(hhmm(late[0]!.at)).toBe('2026-12-23 9:00');
  });
  it('ignores items with no deadline, past times and dates beyond the horizon, and caps the count', () => {
    expect(planReminders([item({ dueDate: null }), item({ dueDate: '2027-03-01' })], now, '2026-12-22')).toEqual([]);
    expect(planReminders([item({ dueDate: '2026-12-22' })], new Date(2026, 11, 22, 9, 30, 0), '2026-12-22')).toEqual([]); // 9 am today has passed
    const many = Array.from({ length: 30 }, (_, i) => item({ key: String(i), dueDate: `2026-12-${String(23 + (i % 8)).padStart(2, '0')}` }));
    expect(planReminders(many, now, '2026-12-22', { max: 5 })).toHaveLength(5);
    expect(at(2026, 12, 22)).toBeInstanceOf(Date);
  });
});
