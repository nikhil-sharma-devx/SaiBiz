import type { Db, Row } from '@/db/types';
import { decodeRow, type Plain } from '@/db/rowStore';

/** Read-only labour (per-brick) queries. Earned = work entries, Paid = payment entries. */

export interface LabourerSummary {
  id: string; name: string; phone: string | null; ratePaise: number; archived: boolean;
  bricks: number; earnedPaise: number; paidPaise: number; balancePaise: number;
}

export async function labourSummaries(db: Db, includeArchived = false): Promise<LabourerSummary[]> {
  const rows = await db.all<Row>(
    `SELECT l.id, l.name, l.phone, l.rate_per_brick_paise, l.archived,
            COALESCE(SUM(CASE WHEN e.entry_type='work' THEN e.bricks END),0) bricks,
            COALESCE(SUM(CASE WHEN e.entry_type='work' THEN e.amount_paise END),0) earned,
            COALESCE(SUM(CASE WHEN e.entry_type='payment' THEN e.amount_paise END),0) paid
       FROM labourers l LEFT JOIN labour_entries e ON e.labourer_id = l.id AND e.deleted_at IS NULL
      WHERE l.deleted_at IS NULL ${includeArchived ? '' : 'AND l.archived = 0'}
      GROUP BY l.id ORDER BY l.name COLLATE NOCASE`);
  return rows.map((r) => ({
    id: r.id as string, name: r.name as string, phone: (r.phone as string) ?? null, ratePaise: Number(r.rate_per_brick_paise), archived: !!r.archived,
    bricks: Number(r.bricks), earnedPaise: Number(r.earned), paidPaise: Number(r.paid), balancePaise: Number(r.earned) - Number(r.paid),
  }));
}

export async function labourLedger(db: Db, labourerId: string): Promise<Plain[]> {
  return (await db.all<Row>(
    `SELECT * FROM labour_entries WHERE labourer_id=? AND deleted_at IS NULL ORDER BY entry_date DESC, created_at DESC`, [labourerId]))
    .map((r) => decodeRow('labour_entries', r));
}
