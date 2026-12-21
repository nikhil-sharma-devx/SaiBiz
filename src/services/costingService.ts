import { getRow, restoreRow, saveRow, type Plain, type StoreEnv } from '@/db/rowStore';
import type { Row } from '@/db/types';
import { materialCostPaise } from '@/domain/costing';
import { parseQtyToMilli, parseRupeesToPaise } from '@/domain/money';
import { assertCanRemove, findBySourceKey, StockError, syncSourcedMovement } from './stockService';

/**
 * A batch is one day's brick run: how many bricks were made and what materials (fly ash, cement, ...) went into them.
 * The unit cost of each material is copied onto the line, so later price changes never rewrite past costing.
 * Materials that track inventory are taken out of stock as "used / consumed".
 */

export class CostingError extends Error {}

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const nz = (s?: string | null) => (s && s.trim() ? s.trim() : null);

export interface MaterialInput {
  id?: string;
  /** A product from Products (tracked in stock if it tracks inventory). Leave empty for a loose material typed by name. */
  productId?: string | null;
  /** Required when there is no product: "Lime", "Fly ash (loose)", "Sand"... */
  name?: string;
  unit?: string;
  quantity: string;
  /** ₹ per unit; blank = the last cost used for it (purchase rate for a product, previous entry for a loose material), else 0. */
  unitCost?: string;
}

const matKey = (m: { productId?: string | null; name?: string }) => (m.productId ? `p:${m.productId}` : `n:${(m.name ?? '').trim().toLowerCase()}`);

/** The cost last used for a loose material of this name (paise per unit), or null. */
export async function lastLooseCost(db: StoreEnv['db'], name: string): Promise<number | null> {
  const r = await db.first<{ c: number }>(`SELECT unit_cost_paise AS c FROM batch_materials WHERE product_id IS NULL AND LOWER(product_name)=? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1`, [name.trim().toLowerCase()]);
  return r ? Number(r.c) : null;
}
export interface BatchInput { id?: string; date: string; productId?: string | null; productName?: string; bricks: string; notes?: string; materials: MaterialInput[] }

/** The latest finalized purchase rate for a product (paise per unit), or null. */
export async function lastPurchaseRate(db: StoreEnv['db'], productId: string): Promise<number | null> {
  const r = await db.first<{ rate: number }>(
    `SELECT i.rate_paise AS rate FROM purchase_items i JOIN purchases p ON p.id = i.purchase_id
      WHERE i.product_id=? AND i.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status='finalized' ORDER BY p.purchase_date DESC, p.created_at DESC LIMIT 1`, [productId]);
  return r ? Number(r.rate) : null;
}

async function syncMaterialStock(env: StoreEnv, line: Plain, date: string, deleted: boolean): Promise<void> {
  const key = `batchmat:${line.id as string}`;
  const label = String(line.product_name ?? 'this material');
  try {
    // Loose materials (no product) are costed by name and never touch stock.
    if (!line.product_id) return;
    const prod = await getRow(env.db, 'products', line.product_id as string);
    // Only materials you already track in inventory are deducted. Others are costed but not counted.
    if (deleted || !prod || prod.deleted_at || !prod.track_inventory) { await syncSourcedMovement(env, key, null, label); return; }
    // Only the extra beyond what this line already took out has to be in stock.
    const had = await findBySourceKey(env.db, key);
    const already = had && had.product_id === line.product_id ? -Number(had.quantity_milli) : 0;
    await assertCanRemove(env, line.product_id as string, Number(line.quantity_milli) - already, label);
    await syncSourcedMovement(env, key, { productId: line.product_id as string, type: 'consumption', quantityMilli: -Number(line.quantity_milli), date, notes: `Used in brick making · ${label}` }, label);
  } catch (e) { if (e instanceof StockError) throw new CostingError(e.message); throw e; }
}

export async function saveBatch(env: StoreEnv, p: BatchInput): Promise<Plain> {
  if (!isoDate.test(p.date)) throw new CostingError('Pick a valid date');
  const bricks = parseQtyToMilli(p.bricks);
  if (bricks === null || bricks <= 0) throw new CostingError('Enter how many bricks were made (more than zero)');
  const seen = new Set<string>();
  for (const m of p.materials) {
    if (!m.productId && !m.name?.trim()) throw new CostingError('Give every material a name');
    const k = matKey(m);
    if (seen.has(k)) throw new CostingError('Each material can be listed once per day. Add the quantities together.');
    seen.add(k);
  }

  return env.db.transaction(async () => {
    const existing = p.id ? await getRow(env.db, 'production_batches', p.id) : null;
    if (p.id && (!existing || existing.deleted_at)) throw new CostingError('Daily record not found');

    let productName = nz(p.productName);
    if (p.productId) {
      const prod = await getRow(env.db, 'products', p.productId);
      if (!prod || prod.deleted_at) throw new CostingError('Product not found');
      productName = String(prod.name);
    }
    const batch = await saveRow(env, 'production_batches', {
      id: p.id, batch_date: p.date, product_id: p.productId ?? null, product_name: productName, bricks_made_milli: bricks, notes: nz(p.notes),
    }, { inTx: true });

    const old = p.id ? await env.db.all<Row>(`SELECT * FROM batch_materials WHERE batch_id=? AND deleted_at IS NULL`, [p.id]) : [];
    const keep = new Set(p.materials.map((m) => m.id).filter(Boolean) as string[]);
    for (const o of old) {
      if (!keep.has(o.id as string)) {
        await saveRow(env, 'batch_materials', { id: o.id, deleted_at: env.clock.now() }, { inTx: true });
        await syncMaterialStock(env, o, p.date, true);
      }
    }
    for (const m of p.materials) {
      const qty = parseQtyToMilli(m.quantity);
      if (qty === null || qty <= 0) throw new CostingError('Enter a quantity for every material (more than zero)');
      let name: string; let unit: string;
      if (m.productId) {
        const prod = await getRow(env.db, 'products', m.productId);
        if (!prod || prod.deleted_at) throw new CostingError('Material not found');
        name = String(prod.name); unit = String(prod.uom ?? '');
      } else { name = m.name!.trim(); unit = nz(m.unit) ?? ''; }
      let unitCost: number | null;
      if (m.unitCost?.trim()) unitCost = parseRupeesToPaise(m.unitCost);
      else unitCost = (m.productId ? await lastPurchaseRate(env.db, m.productId) : await lastLooseCost(env.db, name)) ?? 0;
      if (unitCost === null || unitCost < 0) throw new CostingError(`Enter a valid cost for ${name}`);
      const line = await saveRow(env, 'batch_materials', {
        id: m.id, batch_id: batch.id, product_id: m.productId ?? null, product_name: name, unit, quantity_milli: qty,
        unit_cost_paise: unitCost, cost_paise: materialCostPaise(qty, unitCost),
      }, { inTx: true });
      await syncMaterialStock(env, line, p.date, false);
    }
    return batch;
  });
}

export async function deleteBatch(env: StoreEnv, id: string): Promise<true> {
  await env.db.transaction(async () => {
    const b = await getRow(env.db, 'production_batches', id);
    if (!b || b.deleted_at) throw new CostingError('Daily record not found');
    const now = env.clock.now();
    for (const l of await env.db.all<Row>(`SELECT * FROM batch_materials WHERE batch_id=? AND deleted_at IS NULL`, [id])) {
      await saveRow(env, 'batch_materials', { id: l.id, deleted_at: now }, { inTx: true });
      await syncMaterialStock(env, l, String(b.batch_date), true);
    }
    await saveRow(env, 'production_batches', { id, deleted_at: now }, { inTx: true });
  });
  return true;
}

export async function restoreBatch(env: StoreEnv, id: string): Promise<true> {
  await env.db.transaction(async () => {
    const b = await getRow(env.db, 'production_batches', id);
    if (!b || !b.deleted_at) throw new CostingError('Daily record not found');
    const stamp = b.deleted_at as string;
    await restoreRow(env, 'production_batches', id, { inTx: true });
    for (const l of await env.db.all<Row>(`SELECT id FROM batch_materials WHERE batch_id=? AND deleted_at=?`, [id, stamp])) {
      await restoreRow(env, 'batch_materials', l.id as string, { inTx: true });
      const line = (await getRow(env.db, 'batch_materials', l.id as string))!;
      await syncMaterialStock(env, line, String(b.batch_date), false);
    }
  });
  return true;
}
