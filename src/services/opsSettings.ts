import { saveRow, type StoreEnv } from '@/db/rowStore';
import type { Db, Row } from '@/db/types';
import { parseQtyToMilli, parseRupeesToPaise } from '@/domain/money';

/**
 * Labour / production / inventory settings, persisted in app_settings (synced), never hard-coded in screens.
 * Defaults keep today's behaviour: billing keeps deducting stock, production does not touch stock until switched on.
 */
export interface OpsSettings {
  defaultRatePaise: number;
  defaultUnit: string;
  hourlyTracking: boolean;
  shiftTracking: boolean;
  individualAttendance: boolean;
  linkProduction: boolean;
  linkBilling: boolean;
  /** Standalone transport trips (not tied to an invoice or purchase bill) move stock by default. */
  linkTransport: boolean;
  allowNegativeStock: boolean;
  /** Stock at or below this (milli-units) is "low". 0 = no alert. */
  lowStockMilli: number;
  /** App language. */
  language: 'en' | 'hi';
}

export const OPS_DEFAULTS: OpsSettings = {
  defaultRatePaise: 0, defaultUnit: 'Pcs', hourlyTracking: false, shiftTracking: false, individualAttendance: true,
  linkProduction: false, linkBilling: true, linkTransport: true, allowNegativeStock: false, lowStockMilli: 0, language: 'en',
};

const KEY = 'ops';

export async function getOpsSettings(db: Db): Promise<OpsSettings> {
  const r = await db.first<Row>(`SELECT value FROM app_settings WHERE key=? AND deleted_at IS NULL`, [KEY]);
  if (!r) return { ...OPS_DEFAULTS };
  try { return { ...OPS_DEFAULTS, ...(JSON.parse(String(r.value)) as Partial<OpsSettings>) }; } catch { return { ...OPS_DEFAULTS }; }
}

export async function saveOpsSettings(env: StoreEnv, patch: Partial<OpsSettings>): Promise<OpsSettings> {
  return env.db.transaction(async () => {
    const next = { ...(await getOpsSettings(env.db)), ...patch };
    if (!Number.isInteger(next.defaultRatePaise) || next.defaultRatePaise < 0) throw new Error('Enter a valid default rate');
    if (!Number.isInteger(next.lowStockMilli) || next.lowStockMilli < 0) throw new Error('Enter a valid low-stock level');
    if (!next.defaultUnit.trim()) throw new Error('Enter a default unit');
    const existing = await env.db.first<Row>(`SELECT id FROM app_settings WHERE key=? AND deleted_at IS NULL`, [KEY]);
    await saveRow(env, 'app_settings', { id: existing?.id as string | undefined, key: KEY, value: next }, { inTx: true });
    return next;
  });
}

/** Form strings -> settings patch (decimal-safe). */
export function settingsFromForm(f: { defaultRate: string; lowStock: string; defaultUnit: string }): Pick<OpsSettings, 'defaultRatePaise' | 'lowStockMilli' | 'defaultUnit'> {
  const rate = parseRupeesToPaise(f.defaultRate || '0');
  const low = parseQtyToMilli(f.lowStock || '0');
  if (rate === null || rate < 0) throw new Error('Enter a valid default rate');
  if (low === null || low < 0) throw new Error('Enter a valid low-stock level');
  return { defaultRatePaise: rate, lowStockMilli: low, defaultUnit: f.defaultUnit.trim() };
}
