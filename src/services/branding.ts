import { saveRow, type StoreEnv } from '@/db/rowStore';
import type { Db, Row } from '@/db/types';

/**
 * How big the logo and the signature are drawn on a bill, as a percentage of the standard size.
 * Kept in app_settings (synced with the account), so it follows the owner to every phone.
 */
export interface BrandSizes { logoScale: number; signatureScale: number }

export const BRAND_DEFAULTS: BrandSizes = { logoScale: 100, signatureScale: 100 };
export const BRAND_MIN = 50;
export const BRAND_MAX = 300;
export const BRAND_STEP = 10;

const KEY = 'branding';

export const clampScale = (n: unknown): number => {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.min(BRAND_MAX, Math.max(BRAND_MIN, v)) : 100;
};

export async function getBranding(db: Db): Promise<BrandSizes> {
  const r = await db.first<Row>(`SELECT value FROM app_settings WHERE key=? AND deleted_at IS NULL`, [KEY]);
  if (!r) return { ...BRAND_DEFAULTS };
  try {
    const j = JSON.parse(String(r.value)) as Partial<BrandSizes>;
    return { logoScale: clampScale(j.logoScale ?? 100), signatureScale: clampScale(j.signatureScale ?? 100) };
  } catch { return { ...BRAND_DEFAULTS }; }
}

export async function saveBranding(env: StoreEnv, b: BrandSizes): Promise<BrandSizes> {
  const next = { logoScale: clampScale(b.logoScale), signatureScale: clampScale(b.signatureScale) };
  await env.db.transaction(async () => {
    const existing = await env.db.first<Row>(`SELECT id FROM app_settings WHERE key=? AND deleted_at IS NULL`, [KEY]);
    await saveRow(env, 'app_settings', { id: existing?.id as string | undefined, key: KEY, value: next }, { inTx: true });
  });
  return next;
}
