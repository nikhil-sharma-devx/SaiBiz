import type { Db, SqlValue } from '@/db/types';

/** Test-only Db adapter over Node's built-in SQLite (real SQL semantics, no mocks). */
export function createNodeDb(): Db {
  const sqlite = (process as unknown as { getBuiltinModule(n: string): { DatabaseSync: new (p: string) => NodeDb } })
    .getBuiltinModule('node:sqlite');
  const raw = new sqlite.DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON');
  let depth = 0;
  return {
    async exec(sql) { raw.exec(sql); },
    async run(sql, params = []) {
      const r = raw.prepare(sql).run(...(params as SqlValue[]));
      return { changes: Number(r.changes) };
    },
    async all<T>(sql: string, params: SqlValue[] = []) {
      return raw.prepare(sql).all(...params) as T[];
    },
    async first<T>(sql: string, params: SqlValue[] = []) {
      return (raw.prepare(sql).get(...params) as T | undefined) ?? null;
    },
    async transaction<T>(fn: () => Promise<T>): Promise<T> {
      const nested = depth > 0;
      const sp = `sp${depth}`;
      raw.exec(nested ? `SAVEPOINT ${sp}` : 'BEGIN');
      depth++;
      try {
        const v = await fn();
        depth--;
        raw.exec(nested ? `RELEASE ${sp}` : 'COMMIT');
        return v;
      } catch (e) {
        depth--;
        raw.exec(nested ? `ROLLBACK TO ${sp}` : 'ROLLBACK');
        throw e;
      }
    },
  };
}

interface NodeStmt {
  run(...p: SqlValue[]): { changes: number | bigint };
  all(...p: SqlValue[]): unknown[];
  get(...p: SqlValue[]): unknown;
}
interface NodeDb {
  exec(sql: string): void;
  prepare(sql: string): NodeStmt;
}
