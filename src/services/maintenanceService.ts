import { getRow, restoreRow, saveRow, type Plain, type StoreEnv } from '@/db/rowStore';
import { parseRupeesToPaise } from '@/domain/money';

/** Plant maintenance: repairs, spares, engineer visits and servicing. The amount is always parts + service, so it cannot drift from its parts. */

export class MaintenanceError extends Error {}

export type MaintenanceCategory = 'machinery' | 'vehicle' | 'electrical' | 'building' | 'tools' | 'fuel' | 'safety' | 'other';
export const MAINTENANCE_CATEGORIES: { value: MaintenanceCategory; label: string }[] = [
  { value: 'machinery', label: 'Machinery' }, { value: 'vehicle', label: 'Vehicle' }, { value: 'electrical', label: 'Electrical' }, { value: 'building', label: 'Building & civil' },
  { value: 'tools', label: 'Tools & spares' }, { value: 'fuel', label: 'Diesel & oil' }, { value: 'safety', label: 'Safety & licences' }, { value: 'other', label: 'Other' },
];
export const maintenanceLabel = (c: string) => MAINTENANCE_CATEGORIES.find((x) => x.value === c)?.label ?? 'Other';

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const nz = (s?: string | null) => (s && s.trim() ? s.trim() : null);

export interface MaintenanceInput {
  id?: string; date: string; category: MaintenanceCategory; /** The machine, vehicle or place it was for. */ asset?: string; /** What was repaired, replaced or serviced. */ item: string;
  vendor?: string; engineerName?: string; engineerPhone?: string; /** ₹ for spares and material. */ parts?: string; /** ₹ for the engineer / labour / visit charge. */ service?: string;
  paidOn?: string; nextServiceDate?: string; notes?: string;
}

export async function saveMaintenance(env: StoreEnv, m: MaintenanceInput): Promise<Plain> {
  if (!isoDate.test(m.date)) throw new MaintenanceError('Pick a valid date');
  if (!MAINTENANCE_CATEGORIES.some((c) => c.value === m.category)) throw new MaintenanceError('Choose a category');
  if (!m.item.trim()) throw new MaintenanceError('Say what was repaired or bought');
  const parts = m.parts?.trim() ? parseRupeesToPaise(m.parts) : 0;
  const service = m.service?.trim() ? parseRupeesToPaise(m.service) : 0;
  if (parts === null || parts < 0) throw new MaintenanceError('Enter a valid cost for the parts');
  if (service === null || service < 0) throw new MaintenanceError('Enter a valid engineer or service charge');
  if (parts + service <= 0) throw new MaintenanceError('Enter the cost: parts, the engineer charge, or both');
  if (m.paidOn && !isoDate.test(m.paidOn)) throw new MaintenanceError('Paid on date is invalid');
  if (m.nextServiceDate && !isoDate.test(m.nextServiceDate)) throw new MaintenanceError('Next service date is invalid');
  if (m.nextServiceDate && m.nextServiceDate < m.date) throw new MaintenanceError('The next service date must be after this job');
  if (m.id) { const e = await getRow(env.db, 'maintenance_jobs', m.id); if (!e || e.deleted_at) throw new MaintenanceError('Job not found'); }
  return saveRow(env, 'maintenance_jobs', {
    id: m.id, job_date: m.date, category: m.category, asset: nz(m.asset), item: m.item.trim(), vendor: nz(m.vendor), engineer_name: nz(m.engineerName), engineer_phone: nz(m.engineerPhone),
    parts_paise: parts, service_paise: service, amount_paise: parts + service, paid_on: nz(m.paidOn), next_service_date: nz(m.nextServiceDate), notes: nz(m.notes),
  });
}

export const deleteMaintenance = (env: StoreEnv, id: string) => saveRow(env, 'maintenance_jobs', { id, deleted_at: env.clock.now() }).then(() => true as const);
export const restoreMaintenance = (env: StoreEnv, id: string) => restoreRow(env, 'maintenance_jobs', id).then(() => true as const);
