import type { Db, Row } from '@/db/types';
import { sortPayItems, summarisePay, type PayItem } from '@/domain/ownerMoney';
import { brickCosting, listBills } from './costingQueries';
import { groupSummaries } from './labourQueries';
import { listPurchases } from './purchaseQueries';
import { listInvoices, receivables } from './queries';
import { listTrips } from './transportQueries';

/** Everything you still have to pay, from every part of the plant, as one list. */
export async function moneyToPay(db: Db, today: string): Promise<PayItem[]> {
  const items: PayItem[] = [];
  for (const b of await listPurchases(db, { today, archived: 'all' })) {
    if (Number(b.outstanding_paise) <= 0) continue;
    items.push({ key: `s:${String(b.id)}`, kind: 'supplier', title: String(b.supplier_name ?? 'Supplier'), subtitle: `Bill ${String(b.supplier_invoice_no ?? '')}`.trim(), dueDate: (b.due_date as string) ?? null, amountPaise: Number(b.outstanding_paise), href: `/purchase/${String(b.id)}` });
  }
  for (const t of await listTrips(db, today, { status: 'unpaid' })) {
    items.push({ key: `t:${t.id}`, kind: 'transport', title: t.transporter ?? t.partyName ?? 'Transport trip', subtitle: [t.vehicleLabel, t.partyName].filter(Boolean).join(' · ') || 'Trip', dueDate: t.dueDate, amountPaise: t.outstandingPaise, href: `/transport/trip/${t.id}` });
  }
  for (const b of await listBills(db, today)) {
    if (b.outstandingPaise <= 0) continue;
    items.push({ key: `b:${b.id}`, kind: 'bill', title: b.type === 'electricity' ? 'Electricity bill' : `${b.type[0]!.toUpperCase()}${b.type.slice(1)} bill`, subtitle: b.billNo ? `Bill ${b.billNo}` : 'Bill', dueDate: b.dueDate, amountPaise: b.outstandingPaise, href: `/bills/${b.id}` });
  }
  for (const j of await db.all<Row>(`SELECT id, item, asset, engineer_name, vendor, amount_paise FROM maintenance_jobs WHERE deleted_at IS NULL AND paid_on IS NULL`)) {
    items.push({ key: `m:${String(j.id)}`, kind: 'maintenance', title: String(j.engineer_name ?? j.vendor ?? j.item), subtitle: [j.item, j.asset].filter(Boolean).join(' · '), dueDate: null, amountPaise: Number(j.amount_paise), href: `/maintenance/form?id=${String(j.id)}` });
  }
  for (const g of await groupSummaries(db, today, true)) {
    if (g.balancePaise > 0) items.push({ key: `c:${g.id}`, kind: 'crew', title: g.name, subtitle: 'Earned, not yet paid', dueDate: null, amountPaise: g.balancePaise, href: `/labour/group/${g.id}` });
  }
  return sortPayItems(items, today);
}

export interface OwnerOverview {
  from: string; to: string;
  salesPaise: number; billedPaise: number; invoices: number;
  costs: { materials: number; labour: number; electricity: number; maintenance: number; transport: number; other: number };
  totalCostPaise: number; profitPaise: number; profitPercent: number | null;
  /** Money that actually moved in the range (not a balance: no opening cash is tracked). */
  receivedPaise: number; paidOutPaise: number; netCashPaise: number;
  purchasedPaise: number;
  toCollect: { totalPaise: number; overduePaise: number; customers: number };
  toPay: ReturnType<typeof summarisePay>;
}

/**
 * The month at a glance. Sales = invoices issued in the range, before GST. Costs are what the plant used or incurred in the range
 * (materials from the daily log, crew pay, electricity share, maintenance, transport, other expenses), so profit is an estimate.
 * Cash is money actually received and paid in the range.
 */
export async function ownerOverview(db: Db, today: string, from: string, to: string): Promise<OwnerOverview> {
  const inv = (await listInvoices(db, { today, archived: 'all' })).filter((x) => x.status === 'issued' && x.invoice_date >= from && x.invoice_date <= to);
  const salesPaise = inv.reduce((a, x) => a + x.taxable_paise, 0);
  const billedPaise = inv.reduce((a, x) => a + x.grand_total_paise, 0);
  const c = (await brickCosting(db, from, to)).costs;
  const one = async (sql: string, args: string[] = [from, to]) => Number((await db.first<{ s: number | null }>(sql, args))?.s ?? 0);
  const transport = c.freight; // all trips, the same figure the brick costing uses
  const costs = { materials: c.materials, labour: c.labour + c.loading, electricity: c.electricity, maintenance: c.maintenance, transport, other: c.other };
  const totalCostPaise = Object.values(costs).reduce((a, x) => a + x, 0);
  const profitPaise = salesPaise - totalCostPaise;

  const receivedPaise = await one(`SELECT SUM(p.amount_paise) s FROM invoice_payments p JOIN invoices i ON i.id=p.invoice_id WHERE p.deleted_at IS NULL AND i.deleted_at IS NULL AND i.status<>'cancelled' AND p.payment_date BETWEEN ? AND ?`);
  const paidOutPaise =
    await one(`SELECT SUM(p.amount_paise) s FROM purchase_payments p JOIN purchases x ON x.id=p.purchase_id WHERE p.deleted_at IS NULL AND x.deleted_at IS NULL AND x.status='finalized' AND p.payment_date BETWEEN ? AND ?`) +
    await one(`SELECT SUM(p.amount_paise) s FROM labour_payments p JOIN labour_groups g ON g.id=p.group_id WHERE p.deleted_at IS NULL AND g.deleted_at IS NULL AND p.payment_date BETWEEN ? AND ?`) +
    await one(`SELECT SUM(p.amount_paise) s FROM transport_payments p JOIN transport_trips t ON t.id=p.trip_id WHERE p.deleted_at IS NULL AND t.deleted_at IS NULL AND p.payment_date BETWEEN ? AND ?`) +
    await one(`SELECT SUM(p.amount_paise) s FROM utility_payments p JOIN utility_bills b ON b.id=p.bill_id WHERE p.deleted_at IS NULL AND b.deleted_at IS NULL AND p.payment_date BETWEEN ? AND ?`) +
    await one(`SELECT SUM(amount_paise) s FROM expenses WHERE deleted_at IS NULL AND expense_date BETWEEN ? AND ?`) +
    await one(`SELECT SUM(amount_paise) s FROM maintenance_jobs WHERE deleted_at IS NULL AND paid_on BETWEEN ? AND ?`);
  const purchasedPaise = (await listPurchases(db, { range: { from, to }, today, archived: 'all' })).reduce((a, x) => a + Number(x.grand_total_paise), 0);

  const rec = await receivables(db, today);
  const overdue = rec.overdueInvoices.reduce((a, x) => a + x.outstanding_paise, 0);
  return {
    from, to, salesPaise, billedPaise, invoices: inv.length, costs, totalCostPaise, profitPaise,
    profitPercent: salesPaise > 0 ? Math.round((profitPaise * 1000) / salesPaise) / 10 : null,
    receivedPaise, paidOutPaise, netCashPaise: receivedPaise - paidOutPaise, purchasedPaise,
    toCollect: { totalPaise: rec.outstanding, overduePaise: overdue, customers: rec.customers.length },
    toPay: summarisePay(await moneyToPay(db, today), today),
  };
}
