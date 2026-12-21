import { getRow, saveRow, type Plain, type StoreEnv } from '@/db/rowStore';
import type { Db, Row } from '@/db/types';
import { milliToDecimal } from '@/domain/money';
import { getOpsSettings } from './opsSettings';

/**
 * Automatic stock movements. Each one carries the key of the document line that caused it
 * (`invoice:<id>:<item>`, `production:<id>`), so posting twice is impossible: the second call finds the first.
 */

export class StockError extends Error {}

export async function currentStockMilli(db: Db, productId: string): Promise<number> {
  const r = await db.first<{ s: number | null }>(`SELECT SUM(quantity_milli) AS s FROM stock_movements WHERE product_id=? AND deleted_at IS NULL`, [productId]);
  return Number(r?.s ?? 0);
}

export const findBySourceKey = (db: Db, key: string) =>
  db.first<Row>(`SELECT id, quantity_milli, product_id FROM stock_movements WHERE source_key=? AND deleted_at IS NULL`, [key]);

/** Throws a clear message when `needMilli` more units would take the product below zero (unless negative stock is allowed). */
export async function assertCanRemove(env: StoreEnv, productId: string, needMilli: number, label: string): Promise<void> {
  if (needMilli <= 0) return;
  const ops = await getOpsSettings(env.db);
  if (ops.allowNegativeStock) return;
  const have = await currentStockMilli(env.db, productId);
  if (have < needMilli) {
    throw new StockError(`Not enough stock of ${label}: ${milliToDecimal(have) || '0'} in stock, ${milliToDecimal(needMilli)} needed. Add production first, or allow negative stock in Settings.`);
  }
}

export interface AutoMovement {
  sourceKey: string;
  productId: string;
  type: string;
  /** Signed: negative takes stock out. */
  quantityMilli: number;
  date: string;
  notes?: string | null;
  invoiceId?: string | null;
  productionId?: string | null;
}

/** Post once. Returns the existing movement when the key was already used. Call inside a transaction. */
export async function postAutoMovement(env: StoreEnv, m: AutoMovement): Promise<{ id: string; created: boolean }> {
  const found = await findBySourceKey(env.db, m.sourceKey);
  if (found) return { id: found.id as string, created: false };
  const row = await saveRow(env, 'stock_movements', {
    product_id: m.productId, movement_type: m.type, quantity_milli: m.quantityMilli, movement_date: m.date,
    notes: m.notes ?? null, invoice_id: m.invoiceId ?? null, production_id: m.productionId ?? null, source_key: m.sourceKey,
  }, { inTx: true });
  return { id: row.id as string, created: true };
}

/**
 * Keep the movement for a source document in step with the document: create, change (only the difference is applied
 * to stock) or remove (pass null). Call inside a transaction.
 */
export async function syncSourcedMovement(env: StoreEnv, sourceKey: string, want: Omit<AutoMovement, 'sourceKey'> | null, label: string): Promise<void> {
  const found = await findBySourceKey(env.db, sourceKey);
  if (!want) {
    if (!found) return;
    await assertCanRemove(env, found.product_id as string, Number(found.quantity_milli), label);
    await saveRow(env, 'stock_movements', { id: found.id, deleted_at: env.clock.now() }, { inTx: true });
    return;
  }
  if (!found) { await postAutoMovement(env, { ...want, sourceKey }); return; }
  if (found.product_id !== want.productId) {
    await assertCanRemove(env, found.product_id as string, Number(found.quantity_milli), label);
    await saveRow(env, 'stock_movements', { id: found.id, deleted_at: env.clock.now() }, { inTx: true });
    await postAutoMovement(env, { ...want, sourceKey });
    return;
  }
  const delta = want.quantityMilli - Number(found.quantity_milli);
  if (delta < 0) await assertCanRemove(env, want.productId, -delta, label);
  await saveRow(env, 'stock_movements', {
    id: found.id, quantity_milli: want.quantityMilli, movement_date: want.date, notes: want.notes ?? null,
  }, { inTx: true });
}

/** Make sure the product takes part in stock tracking. */
export async function ensureTracked(env: StoreEnv, productId: string): Promise<Plain> {
  const prod = await getRow(env.db, 'products', productId);
  if (!prod || prod.deleted_at) throw new StockError('Product not found');
  if (!prod.track_inventory) await saveRow(env, 'products', { id: productId, track_inventory: true }, { inTx: true });
  return prod;
}
