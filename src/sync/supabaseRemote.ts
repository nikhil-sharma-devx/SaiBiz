import type { SupabaseClient } from '@supabase/supabase-js';
import { TABLE_BY_NAME, allCols } from '@/db/schema';
import type { Plain } from '@/db/rowStore';
import { NetworkError, type PushResult, type RemoteApi } from './types';

/** Cloud tables share a Supabase project with another app, so they carry a prefix. Local SQLite names are unchanged. */
export const remoteTable = (table: string) => `saibiz_${table}`;

const isNetwork = (e: { message?: string; status?: number; code?: string } | null) =>
  !!e && (/jwt expired|jwt.*invalid|invalid jwt/i.test(e.message ?? '') || e.code === 'PGRST301' || e.status === 401 || e.status === 0 || e.status === undefined && /fetch|network|timeout|failed to/i.test(e.message ?? '') || (e.status ?? 0) >= 500 || e.status === 408 || e.status === 429);

/** Only synced columns are ever sent; server-owned fields (version, updated_at) are ignored by triggers. */
function payload(table: string, row: Plain): Plain {
  const out: Plain = {};
  for (const c of Object.keys(allCols(TABLE_BY_NAME[table]!))) out[c] = row[c] ?? null;
  return out;
}

export function createSupabaseRemote(client: SupabaseClient): RemoteApi {
  return {
    async push(table, row, baseVersion): Promise<PushResult> {
      const body = payload(table, row);
      if (baseVersion === 0) {
        const { data, error } = await client.from(remoteTable(table)).insert(body).select().single();
        if (!error) return { kind: 'ok', row: data as Plain };
        if (error.code === '23505' && /_pkey/.test(error.message + (error.details ?? ''))) {
          // Same id already exists: our earlier request landed, or another device made it.
          const { data: ex, error: e2 } = await client.from(remoteTable(table)).select().eq('id', row.id as string).maybeSingle();
          if (e2) throw new NetworkError(e2.message);
          return { kind: 'exists', row: (ex as Plain | null) ?? ({} as Plain) };
        }
        if (isNetwork(error as never)) throw new NetworkError(error.message);
        return { kind: 'rejected', code: error.code ?? 'unknown', message: error.message };
      }
      const { id: _id, user_id: _uid, version: _v, created_at: _c, ...patch } = body;
      void _id; void _uid; void _v; void _c;
      const { data, error } = await client.from(remoteTable(table)).update(patch).eq('id', row.id as string).eq('version', baseVersion).select();
      if (error) {
        if (isNetwork(error as never)) throw new NetworkError(error.message);
        return { kind: 'rejected', code: error.code ?? 'unknown', message: error.message };
      }
      if (data && data.length === 1) return { kind: 'ok', row: data[0] as Plain };
      const { data: cur, error: e3 } = await client.from(remoteTable(table)).select().eq('id', row.id as string).maybeSingle();
      if (e3) throw new NetworkError(e3.message);
      return { kind: 'stale', row: (cur as Plain | null) ?? null };
    },

    async pullSince(table, cursor, limit): Promise<Plain[]> {
      let q = client.from(remoteTable(table)).select().order('updated_at', { ascending: true }).order('id', { ascending: true }).limit(limit);
      if (cursor) q = q.gte('updated_at', cursor);
      const { data, error } = await q;
      if (error) throw new NetworkError(error.message);
      return (data ?? []) as Plain[];
    },
  };
}

export interface CloudSchemaProblem { table: string; message: string }

/**
 * Asks the cloud database for every column the app syncs, one table at a time, without reading any rows.
 * A table or column that is missing means a Supabase migration has not been applied yet.
 */
export async function checkCloudSchema(client: SupabaseClient): Promise<{ checked: number; problems: CloudSchemaProblem[] }> {
  const problems: CloudSchemaProblem[] = [];
  const tables = Object.keys(TABLE_BY_NAME);
  for (const t of tables) {
    const cols = Object.keys(allCols(TABLE_BY_NAME[t]!)).join(',');
    const { error } = await client.from(remoteTable(t)).select(cols).limit(0);
    if (error) problems.push({ table: t, message: error.message });
  }
  return { checked: tables.length, problems };
}
