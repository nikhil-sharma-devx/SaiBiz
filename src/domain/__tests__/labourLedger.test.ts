import { addDaysIso, balanceStatus, buildLedger, productionCostPaise, weekStartIso } from '../labourLedger';

describe('labour ledger maths', () => {
  it('cost = quantity x rate with no float error (₹0.80 x 10,000 = ₹8,000)', () => {
    expect(productionCostPaise(10_000_000, 80)).toBe(800_000);
    expect(productionCostPaise(12_000_000, 80)).toBe(960_000);
    expect(productionCostPaise(2_500, 80)).toBe(200); // 2.5 units x ₹0.80 = ₹2.00
    expect(productionCostPaise(1_000, 83)).toBe(83);
  });

  it('classifies the balance', () => {
    expect(balanceStatus(300_000)).toBe('pending');
    expect(balanceStatus(0)).toBe('settled');
    expect(balanceStatus(-400_000)).toBe('advance');
  });

  it('reproduces the advance example: ₹17,000 paid against ₹8,000 earned = ₹9,000 advance', () => {
    const src = (id: string, date: string, amountPaise: number) => ({ id, date, createdAt: `${date}T10:00:00Z`, amountPaise, description: id });
    const { rows, totals } = buildLedger(
      [src('p2', '2026-12-22', 800_000)],
      [src('a1', '2026-12-21', 500_000), src('a3', '2026-12-23', 200_000), src('a4', '2026-12-24', 1_000_000)],
    );
    expect(rows.map((r) => r.balancePaise)).toEqual([-500_000, 300_000, 100_000, -900_000]);
    expect(totals).toMatchObject({ earnedPaise: 800_000, paidPaise: 1_700_000, balancePaise: -900_000, advancePaise: 900_000, pendingPaise: 0, status: 'advance', lastPaymentDate: '2026-12-24' });
  });

  it('a back-dated entry slots into place and later balances recalculate', () => {
    const src = (id: string, date: string, amountPaise: number, c = '1') => ({ id, date, createdAt: `2026-12-30T10:00:0${c}Z`, amountPaise, description: id });
    const before = buildLedger([src('p1', '2026-12-22', 100_000)], [src('pay', '2026-12-25', 100_000)]);
    expect(before.totals.balancePaise).toBe(0);
    const after = buildLedger([src('p1', '2026-12-22', 100_000), src('late', '2026-12-23', 50_000, '2')], [src('pay', '2026-12-25', 100_000)]);
    expect(after.rows.map((r) => r.id)).toEqual(['p1', 'late', 'pay']);
    expect(after.rows.map((r) => r.balancePaise)).toEqual([100_000, 150_000, 50_000]);
  });

  it('week starts on Monday and dates add without timezone drift', () => {
    expect(weekStartIso('2026-12-21')).toBe('2026-12-21'); // Monday
    expect(weekStartIso('2026-12-27')).toBe('2026-12-21'); // Sunday
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
  });
});
