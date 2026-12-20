export type SqlValue = string | number | null;
export type Row = Record<string, SqlValue>;

/** Minimal async SQL surface. expo-sqlite implements it in the app; node:sqlite in tests. */
export interface Db {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlValue[]): Promise<{ changes: number }>;
  all<T = Row>(sql: string, params?: SqlValue[]): Promise<T[]>;
  first<T = Row>(sql: string, params?: SqlValue[]): Promise<T | null>;
  /** Runs fn inside BEGIN/COMMIT; rolls back on throw. Calls must not interleave. */
  transaction<T>(fn: () => Promise<T>): Promise<T>;
}

export interface Clock {
  now(): string; // ISO timestamp
}
export const systemClock: Clock = { now: () => new Date().toISOString() };

export type UuidFn = () => string;
