import { TABLE_BY_NAME, allCols, type ColKind } from './schema';
import type { Clock, Db, Row, SqlValue, UuidFn } from './types';

/**
 * Generic row persistence with the transactional outbox:
 * the row write and its sync_queue entry commit together or not at all.
 */

export type Plain = Record<string, unknown>;

export function encodeValue(kind: ColKind, v: unknown): SqlValue {
  if (v === undefined || v === null) return null;
  switch (kind) {
    case 'bool': return v ? 1 : 0;
    case 'json': return typeof v === 'string' ? v : JSON.stringify(v);
    case 'int': return Number(v);
    default: return String(v);
  }
}

export function decodeValue(kind: ColKind, v: SqlValue | undefined): unknown {
  if (v === undefined || v === null) return null;
  switch (kind) {
    case 'bool': return v === 1 || v === '1' || v === 'true';
    case 'json': return typeof v === 'string' ? JSON.parse(v) : v;
    default: return v;
  }
}

/** SQLite row -> plain object (booleans/json decoded). Local-only columns dropped. */
export function decodeRow(table: string, row: Row): Plain {
  const cols = allCols(TABLE_BY_NAME[table]!);
  const out: Plain = {};
  for (const [c, k] of Object.entries(cols)) out[c] = decodeValue(k, row[c]);
  return out;
}

/** Plain/remote object -> SQL values for the synced columns only. */
export function encodeRow(table: string, obj: Plain): Row {
  const cols = allCols(TABLE_BY_NAME[table]!);
  const out: Row = {};
  for (const [c, k] of Object.entries(cols)) if (c in obj) out[c] = encodeValue(k, obj[c]);
  return out;
}

export interface StoreEnv {
  db: Db;
  clock: Clock;
  uuid: UuidFn;
  userId: string;
}

export async function getRow(db: Db, table: string, id: string): Promise<Plain | null> {
  const r = await db.first(`SELECT * FROM ${table} WHERE id = ?`, [id]);
  return r ? decodeRow(table, r) : null;
}

/**
 * Insert or update. Bumps `version`, stamps updated_at, flags the row `pending` and
 * (re)queues exactly one outbox entry. Must be called inside or outside a transaction;
 * it opens its own only when `inTx` is false.
 */
export async function saveRow(
  env: StoreEnv,
  table: string,
  values: Plain,
  opts: { inTx?: boolean } = {},
): Promise<Plain> {
  const work = async (): Promise<Plain> => {
    const { db, clock, userId } = env;
    const def = TABLE_BY_NAME[table];
    if (!def) throw new Error(`Unknown table ${table}`);
    const id = (values.id as string | undefined) ?? env.uuid();
    const existing = await db.first<Row>(`SELECT * FROM ${table} WHERE id = ?`, [id]);
    if (existing && existing.user_id !== userId) throw new Error('Row belongs to another account');
    const now = clock.now();
    const merged: Plain = existing ? { ...decodeRow(table, existing), ...values } : { ...values };
    merged.id = id;
    merged.user_id = userId;
    merged.created_at = existing ? existing.created_at : (values.created_at ?? now);
    merged.updated_at = now;
    merged.version = existing ? Number(existing.version) + 1 : 1;
    merged.deleted_at = merged.deleted_at ?? null;

    const enc = encodeRow(table, merged);
    const names = Object.keys(enc);
    const placeholders = names.map(() => '?').join(',');
    const updates = names.filter((n) => n !== 'id').map((n) => `${n}=excluded.${n}`).join(',');
    await db.run(
      `INSERT INTO ${table} (${names.join(',')}, sync_status) VALUES (${placeholders}, 'pending')
       ON CONFLICT(id) DO UPDATE SET ${updates}, sync_status='pending'`,
      names.map((n) => enc[n]!),
    );
    await enqueue(env, table, id, merged.version as number);
    return merged;
  };
  return opts.inTx ? work() : env.db.transaction(work);
}

export async function softDeleteRow(env: StoreEnv, table: string, id: string): Promise<void> {
  await saveRow(env, table, { id, deleted_at: env.clock.now() });
}

/** Undo of `softDeleteRow`: clears deleted_at (bumps version, re-queues for sync). */
export async function restoreRow(env: StoreEnv, table: string, id: string, opts: { inTx?: boolean } = {}): Promise<void> {
  const existing = await getRow(env.db, table, id);
  if (!existing) throw new Error('Nothing to restore');
  await saveRow(env, table, { id, deleted_at: null }, opts);
}

async function enqueue(env: StoreEnv, table: string, rowId: string, version: number): Promise<void> {
  const { db, clock } = env;
  // Coalesce: an unsent entry for this row is superseded by the newest state.
  await db.run(
    `DELETE FROM sync_queue WHERE table_name=? AND row_id=? AND status IN ('pending','failed')`,
    [table, rowId],
  );
  const now = clock.now();
  await db.run(
    `INSERT INTO sync_queue (id, table_name, row_id, op, idempotency_key, status, attempts, created_at, updated_at)
     VALUES (?,?,?,?,?, 'pending', 0, ?, ?)
     ON CONFLICT(idempotency_key) DO NOTHING`,
    [env.uuid(), table, rowId, 'upsert', `${rowId}:${version}`, now, now],
  );
}
