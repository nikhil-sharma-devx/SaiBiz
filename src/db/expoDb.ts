import * as SQLite from 'expo-sqlite';
import type { Db, SqlValue } from './types';

/** Shared across the UI-side and sync-side handles of ONE database connection. */
export class DbLock {
  private tail: Promise<void> = Promise.resolve();
  acquire(): Promise<() => void> {
    let release!: () => void;
    const next = new Promise<void>((r) => (release = r));
    const ready = this.tail.then(() => release);
    this.tail = this.tail.then(() => next);
    return ready;
  }
}

/** One physical SQLite file per signed-in user: the strongest local data isolation. */
export const dbFileNameFor = (userId: string) => `ssfa_${userId.replace(/[^a-zA-Z0-9_-]/g, '')}.db`;

export async function openUserDatabase(userId: string): Promise<SQLite.SQLiteDatabase> {
  const raw = await SQLite.openDatabaseAsync(dbFileNameFor(userId));
  await raw.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  return raw;
}

/**
 * Db adapter. Create one handle per concurrent "flow" (UI, sync) over the same connection
 * and lock: each handle tracks its own nesting depth (SAVEPOINTs), the lock keeps the
 * top-level transactions of different handles from interleaving.
 */
export function createExpoDb(raw: SQLite.SQLiteDatabase, lock: DbLock): Db {
  let depth = 0;
  const bind = (p?: SqlValue[]) => (p ?? []) as SQLite.SQLiteBindParams;
  return {
    exec: (sql) => raw.execAsync(sql),
    async run(sql, params) {
      const r = await raw.runAsync(sql, bind(params));
      return { changes: r.changes };
    },
    all: <T>(sql: string, params?: SqlValue[]) => raw.getAllAsync<T>(sql, bind(params)),
    async first<T>(sql: string, params?: SqlValue[]) {
      return (await raw.getFirstAsync<T>(sql, bind(params))) ?? null;
    },
    async transaction<T>(fn: () => Promise<T>): Promise<T> {
      const nested = depth > 0;
      const release = nested ? null : await lock.acquire();
      const sp = `sp${depth}`;
      try {
        await raw.execAsync(nested ? `SAVEPOINT ${sp}` : 'BEGIN IMMEDIATE');
        depth++;
        try {
          const v = await fn();
          depth--;
          await raw.execAsync(nested ? `RELEASE ${sp}` : 'COMMIT');
          return v;
        } catch (e) {
          depth--;
          await raw.execAsync(nested ? `ROLLBACK TO ${sp}` : 'ROLLBACK');
          throw e;
        }
      } finally {
        release?.();
      }
    },
  };
}
