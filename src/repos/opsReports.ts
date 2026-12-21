import type { Db, Row } from '@/db/types';
import { monthKey, weekStartIso } from '@/domain/labourLedger';
import { STOCK_TYPE_LABEL } from '@/services/masterData';
import { groupLedger, groupSummaries } from './labourQueries';
import { stockLevels } from './queries';
import type { ReportData } from './reportDefs';

/** Labour, production and inventory reports in the same ReportData shape the sales reports use, so on-screen, PDF and Excel share one path. */

export type OpsReportKey =
  | 'att_daily' | 'att_member' | 'att_group' | 'att_monthly' | 'pay_group' | 'pending' | 'advance' | 'ledger'
  | 'prod_daily' | 'prod_week' | 'prod_month' | 'prod_hourly' | 'prod_shift' | 'prod_group' | 'prod_product' | 'prod_cost'
  | 'inv_current' | 'inv_daily' | 'inv_closing' | 'inv_production' | 'inv_sales' | 'inv_damaged' | 'inv_adjust' | 'inv_low';

export type OpsSection = 'Labour' | 'Production' | 'Inventory';
export interface OpsReportDef { key: OpsReportKey; label: string; section: OpsSection; needs?: 'group' | 'product' }

export const OPS_REPORTS: OpsReportDef[] = [
  { key: 'ledger', label: 'Labour ledger', section: 'Labour', needs: 'group' },
  { key: 'pay_group', label: 'Group payments', section: 'Labour' },
  { key: 'pending', label: 'Pending payments', section: 'Labour' },
  { key: 'advance', label: 'Advance payments', section: 'Labour' },
  { key: 'att_daily', label: 'Daily attendance', section: 'Labour' },
  { key: 'att_member', label: 'Member attendance', section: 'Labour' },
  { key: 'att_group', label: 'Group attendance', section: 'Labour' },
  { key: 'att_monthly', label: 'Monthly attendance', section: 'Labour' },
  { key: 'prod_daily', label: 'Daily production', section: 'Production' },
  { key: 'prod_week', label: 'Weekly production', section: 'Production' },
  { key: 'prod_month', label: 'Monthly production', section: 'Production' },
  { key: 'prod_hourly', label: 'Hourly production', section: 'Production' },
  { key: 'prod_shift', label: 'Shift-wise production', section: 'Production' },
  { key: 'prod_group', label: 'Group-wise production', section: 'Production' },
  { key: 'prod_product', label: 'Product-wise production', section: 'Production' },
  { key: 'prod_cost', label: 'Production cost', section: 'Production' },
  { key: 'inv_current', label: 'Current stock', section: 'Inventory' },
  { key: 'inv_daily', label: 'Daily stock movement', section: 'Inventory', needs: 'product' },
  { key: 'inv_closing', label: 'Closing stock on a date', section: 'Inventory' },
  { key: 'inv_production', label: 'Production stock-in', section: 'Inventory' },
  { key: 'inv_sales', label: 'Sales stock-out', section: 'Inventory' },
  { key: 'inv_damaged', label: 'Damaged stock', section: 'Inventory' },
  { key: 'inv_adjust', label: 'Stock adjustments', section: 'Inventory' },
  { key: 'inv_low', label: 'Low stock', section: 'Inventory' },
];

export interface OpsReportOpts { groupId?: string; productId?: string; ledgerType?: 'all' | 'production' | 'payment'; lowStockMilli?: number }
type Cell = string | number;
const sum = (rows: Cell[][], i: number) => rows.reduce((a, r) => a + Number(r[i]), 0);
const T = (label: string) => ({ label, kind: 'text' as const });
const M = (label: string) => ({ label, kind: 'money' as const });
const Q = (label: string) => ({ label, kind: 'qty' as const });
const N = (label: string) => ({ label, kind: 'int' as const });

const MOVE_TYPES: Partial<Record<OpsReportKey, string[]>> = {
  inv_production: ['production'], inv_sales: ['sale', 'sale_reversal', 'sales_return'], inv_damaged: ['damaged'],
  inv_adjust: ['adjustment', 'correction', 'manual_in', 'manual_out', 'consumption', 'opening'],
};

export async function buildOpsReport(db: Db, key: OpsReportKey, r: { from: string; to: string }, today: string, o: OpsReportOpts = {}): Promise<ReportData> {
  const def = OPS_REPORTS.find((x) => x.key === key)!;
  const sub = r.from === '0000-01-01' ? (r.to === '9999-12-31' ? 'All dates' : `Up to ${r.to}`) : r.to === '9999-12-31' ? `From ${r.from}` : `${r.from} to ${r.to}`;
  const gFilter = o.groupId ? ' AND group_id = ?' : '';
  const gArgs = (a: string[]) => (o.groupId ? [...a, o.groupId] : a);
  const out = (columns: ReportData['columns'], rows: Cell[][], totals?: Cell[], subtitle = sub): ReportData => ({ title: def.label, subtitle, columns, rows, totals });

  switch (key) {
    // -------------------------------------------------------------- labour
    case 'ledger': {
      if (!o.groupId) return out([T('Date'), T('Description'), M('Earned'), M('Paid'), M('Balance')], [], undefined, 'Choose a labour group');
      const { rows, totals } = await groupLedger(db, o.groupId, { from: r.from, to: r.to, type: o.ledgerType });
      const name = (await db.first<Row>(`SELECT name FROM labour_groups WHERE id=?`, [o.groupId]))?.name;
      const data = rows.map((x) => [x.date, x.description, x.earnedPaise, x.paidPaise, x.balancePaise]);
      const note = totals.status === 'advance' ? `advance ${(totals.advancePaise / 100).toLocaleString('en-IN')}` : totals.status === 'settled' ? 'settled' : `pending ${(totals.pendingPaise / 100).toLocaleString('en-IN')}`;
      return out([T('Date'), T('Description'), M('Earned'), M('Paid'), M('Balance')], data, ['Period total', '', sum(data, 2), sum(data, 3), totals.balancePaise], `${String(name ?? '')} · ${sub} · current balance: ${note}`);
    }
    case 'pay_group': {
      const rows: Cell[][] = [];
      for (const g of (await groupSummaries(db, today, true)).filter((x) => !o.groupId || x.id === o.groupId)) {
        const e = await db.first<{ s: number | null }>(`SELECT SUM(cost_paise) s FROM production_entries WHERE group_id=? AND deleted_at IS NULL AND entry_date BETWEEN ? AND ?`, [g.id, r.from, r.to]);
        const p = await db.first<{ s: number | null }>(`SELECT SUM(amount_paise) s FROM labour_payments WHERE group_id=? AND deleted_at IS NULL AND payment_date BETWEEN ? AND ?`, [g.id, r.from, r.to]);
        rows.push([g.name, Number(e?.s ?? 0), Number(p?.s ?? 0), g.balancePaise, g.lastPaymentDate ?? '—']);
      }
      return out([T('Group'), M('Earned (period)'), M('Paid (period)'), M('Balance now'), T('Last payment')], rows, ['Total', sum(rows, 1), sum(rows, 2), sum(rows, 3), '']);
    }
    case 'pending':
    case 'advance': {
      const pend = key === 'pending';
      const rows = (await groupSummaries(db, today, true)).filter((g) => (!o.groupId || g.id === o.groupId) && (pend ? g.balancePaise > 0 : g.balancePaise < 0)).map((g) => [g.name, Math.abs(g.balancePaise), g.lastPaymentDate ?? '—']);
      return out([T('Group'), M(pend ? 'Payment pending' : 'Advance given'), T('Last payment')], rows, ['Total', sum(rows, 1), ''], `as of ${today}`);
    }
    case 'att_daily': {
      const rows = (await db.all<Row>(
        `SELECT a.attendance_date d, g.name gn, SUM(a.present) p, SUM(1 - a.present) ab, SUM(CASE WHEN a.member_id IS NULL AND a.present=1 THEN 1 ELSE 0 END) t
           FROM labour_attendance a JOIN labour_groups g ON g.id=a.group_id WHERE a.deleted_at IS NULL AND a.attendance_date BETWEEN ? AND ?${o.groupId ? ' AND a.group_id=?' : ''}
          GROUP BY a.attendance_date, a.group_id ORDER BY a.attendance_date DESC, g.name`, gArgs([r.from, r.to]))).map((x) => [x.d as string, x.gn as string, Number(x.p), Number(x.ab), Number(x.t)]);
      return out([T('Date'), T('Group'), N('Present'), N('Absent'), N('Temporary')], rows, ['Total', '', sum(rows, 2), sum(rows, 3), sum(rows, 4)]);
    }
    case 'att_member': {
      const rows = (await db.all<Row>(
        `SELECT COALESCE(m.name, a.worker_name) nm, SUM(a.present) p, SUM(1 - a.present) ab, SUM(COALESCE(a.minutes,0)) mins
           FROM labour_attendance a LEFT JOIN labour_members m ON m.id=a.member_id WHERE a.deleted_at IS NULL AND a.attendance_date BETWEEN ? AND ?${o.groupId ? ' AND a.group_id=?' : ''}
          GROUP BY COALESCE(a.member_id, a.worker_name) ORDER BY nm COLLATE NOCASE`, gArgs([r.from, r.to]))).map((x) => [x.nm as string, Number(x.p), Number(x.ab), Math.round(Number(x.mins) / 6) / 10]);
      return { ...out([T('Labour'), N('Days present'), N('Days absent'), { label: 'Hours', kind: 'int' }], rows, ['Total', sum(rows, 1), sum(rows, 2), Math.round(sum(rows, 3) * 10) / 10]) };
    }
    case 'att_group': {
      const rows = (await db.all<Row>(
        `SELECT g.name gn, COUNT(DISTINCT a.attendance_date) days, SUM(a.present) p FROM labour_attendance a JOIN labour_groups g ON g.id=a.group_id
          WHERE a.deleted_at IS NULL AND a.attendance_date BETWEEN ? AND ?${o.groupId ? ' AND a.group_id=?' : ''} GROUP BY a.group_id ORDER BY g.name`, gArgs([r.from, r.to])))
        .map((x) => [x.gn as string, Number(x.days), Number(x.p), Number(x.days) ? Math.round((Number(x.p) / Number(x.days)) * 10) / 10 : 0]);
      return out([T('Group'), N('Days recorded'), N('Present (total)'), { label: 'Avg present / day', kind: 'int' }], rows);
    }
    case 'att_monthly': {
      const rows = (await db.all<Row>(
        `SELECT substr(a.attendance_date,1,7) mo, COALESCE(m.name, a.worker_name) nm, SUM(a.present) p, SUM(1 - a.present) ab
           FROM labour_attendance a LEFT JOIN labour_members m ON m.id=a.member_id WHERE a.deleted_at IS NULL AND a.attendance_date BETWEEN ? AND ?${o.groupId ? ' AND a.group_id=?' : ''}
          GROUP BY mo, COALESCE(a.member_id, a.worker_name) ORDER BY mo DESC, nm COLLATE NOCASE`, gArgs([r.from, r.to]))).map((x) => [x.mo as string, x.nm as string, Number(x.p), Number(x.ab)]);
      return out([T('Month'), T('Labour'), N('Present'), N('Absent')], rows);
    }

    // -------------------------------------------------------------- production
    case 'prod_daily': case 'prod_week': case 'prod_month': {
      const days = await db.all<Row>(`SELECT entry_date d, COUNT(*) n, SUM(CASE WHEN activity='production' THEN quantity_milli ELSE 0 END) q, SUM(cost_paise) c FROM production_entries WHERE deleted_at IS NULL AND entry_date BETWEEN ? AND ?${gFilter} GROUP BY entry_date ORDER BY entry_date`, gArgs([r.from, r.to]));
      const keyOf = (d: string) => (key === 'prod_daily' ? d : key === 'prod_week' ? weekStartIso(d) : monthKey(d));
      const m = new Map<string, { n: number; q: number; c: number }>();
      for (const x of days) { const k = keyOf(x.d as string); const v = m.get(k) ?? { n: 0, q: 0, c: 0 }; v.n += Number(x.n); v.q += Number(x.q); v.c += Number(x.c); m.set(k, v); }
      const rows: Cell[][] = [...m.entries()].map(([k, v]) => [key === 'prod_week' ? `Week of ${k}` : k, v.n, v.q, v.c]);
      const avg = days.length ? Math.round(sum(rows, 2) / days.length) : 0;
      return out([T(key === 'prod_daily' ? 'Date' : key === 'prod_week' ? 'Week' : 'Month'), N('Entries'), Q('Quantity'), M('Labour cost')], rows, ['Total', sum(rows, 1), sum(rows, 2), sum(rows, 3)], `${sub} · ${days.length} working day(s) · average ${(avg / 1000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} per working day`);
    }
    case 'prod_hourly': {
      const rows = (await db.all<Row>(
        `SELECT e.entry_date d, e.start_time s, e.end_time en, g.name gn, e.quantity_milli q, e.cost_paise c FROM production_entries e JOIN labour_groups g ON g.id=e.group_id
          WHERE e.deleted_at IS NULL AND e.start_time IS NOT NULL AND e.entry_date BETWEEN ? AND ?${o.groupId ? ' AND e.group_id=?' : ''} ORDER BY e.entry_date, e.start_time`, gArgs([r.from, r.to])))
        .map((x) => [x.d as string, `${String(x.s)}${x.en ? `–${String(x.en)}` : ''}`, x.gn as string, Number(x.q), Number(x.c)]);
      return out([T('Date'), T('Time'), T('Group'), Q('Quantity'), M('Labour cost')], rows, ['Total', '', '', sum(rows, 3), sum(rows, 4)]);
    }
    case 'prod_shift': {
      const rows = (await db.all<Row>(`SELECT COALESCE(shift,'No shift') s, COUNT(*) n, SUM(CASE WHEN activity='production' THEN quantity_milli ELSE 0 END) q, SUM(cost_paise) c FROM production_entries WHERE deleted_at IS NULL AND entry_date BETWEEN ? AND ?${gFilter} GROUP BY COALESCE(shift,'No shift') ORDER BY s`, gArgs([r.from, r.to])))
        .map((x) => [x.s as string, Number(x.n), Number(x.q), Number(x.c)]);
      return out([T('Shift'), N('Entries'), Q('Quantity'), M('Labour cost')], rows, ['Total', sum(rows, 1), sum(rows, 2), sum(rows, 3)]);
    }
    case 'prod_group': case 'prod_cost': {
      const rows = (await db.all<Row>(
        `SELECT g.name gn, COUNT(DISTINCT e.entry_date) days, SUM(CASE WHEN e.activity='production' THEN e.quantity_milli ELSE 0 END) q, SUM(e.cost_paise) c FROM production_entries e JOIN labour_groups g ON g.id=e.group_id
          WHERE e.deleted_at IS NULL AND e.entry_date BETWEEN ? AND ? GROUP BY e.group_id ORDER BY g.name`, [r.from, r.to]))
        .map((x) => key === 'prod_cost'
          ? [x.gn as string, Number(x.q), Number(x.q) ? Math.round((Number(x.c) * 1000) / Number(x.q)) : 0, Number(x.c)]
          : [x.gn as string, Number(x.days), Number(x.q), Number(x.days) ? Math.round(Number(x.q) / Number(x.days)) : 0]);
      return key === 'prod_cost'
        ? out([T('Group'), Q('Quantity'), M('Average rate'), M('Labour cost')], rows, ['Total', sum(rows, 1), '', sum(rows, 3)])
        : out([T('Group'), N('Working days'), Q('Quantity'), Q('Average / day')], rows, ['Total', sum(rows, 1), sum(rows, 2), '']);
    }
    case 'prod_product': {
      const rows = (await db.all<Row>(`SELECT COALESCE(product_name,'(not specified)') p, unit, SUM(CASE WHEN activity='production' THEN quantity_milli ELSE 0 END) q, SUM(cost_paise) c FROM production_entries WHERE deleted_at IS NULL AND entry_date BETWEEN ? AND ?${gFilter} GROUP BY COALESCE(product_name,'(not specified)'), unit ORDER BY p`, gArgs([r.from, r.to])))
        .map((x) => [`${String(x.p)} (${String(x.unit)})`, Number(x.q), Number(x.c)]);
      return out([T('Product'), Q('Quantity'), M('Labour cost')], rows, ['Total', '', sum(rows, 2)]);
    }

    // -------------------------------------------------------------- inventory
    case 'inv_current': case 'inv_low': {
      const low = o.lowStockMilli ?? 0;
      let list = await stockLevels(db);
      if (key === 'inv_low') list = list.filter((s) => low > 0 && s.remainingMilli <= low);
      const rows = list.map((s) => [`${s.name} (${s.uom})`, s.remainingMilli, low > 0 && s.remainingMilli <= low ? 'LOW' : s.remainingMilli < 0 ? 'NEGATIVE' : 'OK']);
      return out([T('Product'), Q('In stock'), T('Status')], rows, undefined, key === 'inv_low' ? (low > 0 ? `at or below ${(low / 1000).toLocaleString('en-IN')}` : 'Set a low-stock level in Settings to see alerts') : `as of ${today}`);
    }
    case 'inv_closing': {
      const rows = (await db.all<Row>(
        `SELECT p.name, p.uom, COALESCE(SUM(m.quantity_milli),0) s FROM products p LEFT JOIN stock_movements m ON m.product_id=p.id AND m.deleted_at IS NULL AND m.movement_date <= ?
          WHERE p.deleted_at IS NULL AND p.track_inventory=1 GROUP BY p.id ORDER BY p.name COLLATE NOCASE`, [r.to])).map((x) => [`${String(x.name)} (${String(x.uom)})`, Number(x.s)]);
      return out([T('Product'), Q(`Closing stock on ${r.to}`)], rows, undefined, `closing stock at the end of ${r.to}`);
    }
    case 'inv_daily': {
      if (!o.productId) return out([T('Date'), Q('Opening'), Q('Produced'), Q('Purchased'), Q('Sold'), Q('Other'), Q('Closing')], [], undefined, 'Choose a product');
      const p = await db.first<Row>(`SELECT name, uom FROM products WHERE id=?`, [o.productId]);
      const opening = Number((await db.first<{ s: number | null }>(`SELECT SUM(quantity_milli) s FROM stock_movements WHERE product_id=? AND deleted_at IS NULL AND movement_date < ?`, [o.productId, r.from]))?.s ?? 0);
      const days = await db.all<Row>(
        `SELECT movement_date d,
                SUM(CASE WHEN movement_type='production' THEN quantity_milli ELSE 0 END) prod,
                SUM(CASE WHEN movement_type IN ('purchase','purchase_return') THEN quantity_milli ELSE 0 END) purch,
                SUM(CASE WHEN movement_type IN ('sale','sale_reversal','sales_return') THEN quantity_milli ELSE 0 END) sold,
                SUM(CASE WHEN movement_type NOT IN ('production','purchase','purchase_return','sale','sale_reversal','sales_return') THEN quantity_milli ELSE 0 END) other
           FROM stock_movements WHERE product_id=? AND deleted_at IS NULL AND movement_date BETWEEN ? AND ? GROUP BY movement_date ORDER BY movement_date`, [o.productId, r.from, r.to]);
      let run = opening;
      const rows: Cell[][] = days.map((x) => {
        const open = run;
        run += Number(x.prod) + Number(x.purch) + Number(x.sold) + Number(x.other);
        return [x.d as string, open, Number(x.prod), Number(x.purch), -Number(x.sold), Number(x.other), run];
      });
      return out([T('Date'), Q('Opening'), Q('Produced'), Q('Purchased'), Q('Sold'), Q('Other'), Q('Closing')], rows, ['Period', opening, sum(rows, 2), sum(rows, 3), sum(rows, 4), sum(rows, 5), run], `${String(p?.name ?? '')} (${String(p?.uom ?? '')}) · ${sub} · Closing = Opening + Produced + Purchased − Sold + Other`);
    }
    case 'inv_production': case 'inv_sales': case 'inv_damaged': case 'inv_adjust': {
      const types = MOVE_TYPES[key]!;
      const rows = (await db.all<Row>(
        `SELECT m.movement_date d, p.name pn, p.uom u, m.movement_type t, m.quantity_milli q, m.notes n FROM stock_movements m JOIN products p ON p.id=m.product_id
          WHERE m.deleted_at IS NULL AND m.movement_type IN (${types.map(() => '?').join(',')}) AND m.movement_date BETWEEN ? AND ?${o.productId ? ' AND m.product_id=?' : ''}
          ORDER BY m.movement_date DESC, m.created_at DESC`, [...types, r.from, r.to, ...(o.productId ? [o.productId] : [])]))
        .map((x) => [x.d as string, `${String(x.pn)} (${String(x.u)})`, STOCK_TYPE_LABEL[String(x.t)] ?? String(x.t), Number(x.q), (x.n as string) ?? '']);
      return out([T('Date'), T('Product'), T('Type'), Q('Quantity'), T('Notes')], rows, ['Net', '', '', sum(rows, 3), '']);
    }
  }
}
