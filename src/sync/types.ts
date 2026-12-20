import type { Plain } from '@/db/rowStore';

/** Result of pushing one row. Network-level failures are THROWN, never returned. */
export type PushResult =
  | { kind: 'ok'; row: Plain }                         // inserted/updated; server row returned
  | { kind: 'exists'; row: Plain }                     // insert hit an existing id (retry or other device)
  | { kind: 'stale'; row: Plain | null }               // conditional update matched nothing: server moved on
  | { kind: 'rejected'; code: string; message: string }; // permanent refusal (RLS, unique, immutability)

/** Cloud boundary. Implemented by Supabase in the app and by a fake in tests. */
export interface RemoteApi {
  push(table: string, row: Plain, baseVersion: number): Promise<PushResult>;
  pullSince(table: string, cursor: string | null, limit: number): Promise<Plain[]>;
}

export type SyncPhase = 'idle' | 'pushing' | 'pulling' | 'done' | 'error';

export interface SyncSummary {
  pushed: number;
  failed: number;
  conflicts: number;
  pulled: number;
  skipped?: 'offline' | 'busy' | 'signed_out';
}

export class NetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NetworkError';
  }
}
