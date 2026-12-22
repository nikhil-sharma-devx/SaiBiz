import { TABLES, TABLE_BY_NAME } from '@/db/schema';
import { decodeRow, encodeRow, type Plain, type StoreEnv } from '@/db/rowStore';
import type { Row } from '@/db/types';
import type { PushResult, RemoteApi, SyncSummary } from './types';

/**
 * Offline-first sync engine (transactional outbox).
 *
 *  push: for each queued row (parents first) send the CURRENT row with its last-known
 *        server version as an optimistic-concurrency token. A row is marked `synced`
 *        only after the server confirms it.
 *  pull: fetch rows changed since a per-table cursor and apply them, detecting
 *        divergence with unsynced local edits (never silently overwritten).
 */

export const MAX_AUTO_ATTEMPTS = 8;
export const BASE_BACKOFF_MS = 5_000;
export const MAX_BACKOFF_MS = 60 * 60 * 1000;
const PAGE = 500;

export const backoffMs = (attempts: number): number =>
  Math.min(BASE_BACKOFF_MS * 2 ** Math.max(attempts - 1, 0), MAX_BACKOFF_MS);

interface QueueRow extends Row {
  id: string;
  table_name: string;
  row_id: string;
  attempts: number;
}

export interface SyncEngineOpts {
  env: StoreEnv;
  remote: RemoteApi;
}

/** Business columns only, for "is the server copy the same as mine" comparisons. */
function business(table: string, row: Plain): string {
  const out: Plain = {};
  for (const c of Object.keys(TABLE_BY_NAME[table]!.cols).sort()) out[c] = row[c] ?? null;
  out.deleted_at = row.deleted_at ?? null;
  return JSON.stringify(out, (_k, v) => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? new Date(v).getTime() : v));
}

export class SyncEngine {
  private running = false;
  constructor(private readonly o: SyncEngineOpts) {}

  async run(): Promise<SyncSummary> {
    if (this.running) return { pushed: 0, failed: 0, conflicts: 0, pulled: 0, skipped: 'busy' };
    this.running = true;
    try {
      const push = await this.push();
      let pulled = 0;
      try {
        pulled = await this.pull();
      } catch (e) {
        await this.logError(null, null, `pull failed: ${(e as Error).message}`);
      }
      return { ...push, pulled };
    } finally {
      this.running = false;
    }
  }

  // ------------------------------------------------------------------ push
  async push(): Promise<Omit<SyncSummary, 'pulled'>> {
    const { db, clock } = this.o.env;
    const res = { pushed: 0, failed: 0, conflicts: 0 };
    // A crash mid-send leaves 'syncing' rows; the send is idempotent so just retry them.
    await db.run(`UPDATE sync_queue SET status='pending' WHERE status='syncing'`);

    const rank = new Map(TABLES.map((t) => [t.name, t.rank]));
    const dueRaw = await db.all<QueueRow>(
      `SELECT * FROM sync_queue WHERE status IN ('pending','failed')
         AND (next_attempt_at IS NULL OR next_attempt_at <= ?) ORDER BY created_at`,
      [clock.now()],
    );
    // Order matters because of foreign keys and the cloud's immutability triggers:
    //  1. rows the cloud has never seen (INSERT): parents before children (invoice, then its items);
    //  2. rows the cloud already has (UPDATE): children before parents, so item edits reach the
    //     cloud while the invoice is still a draft there, and only then is the invoice issued.
    const withKind: { q: QueueRow; isInsert: boolean }[] = [];
    for (const q of dueRaw) {
      const r = await db.first<{ server_version: number }>(`SELECT server_version FROM ${q.table_name} WHERE id = ?`, [q.row_id]);
      withKind.push({ q, isInsert: !r || Number(r.server_version) === 0 });
    }
    const rk = (t: string) => rank.get(t) ?? 9;
    withKind.sort((a, b) => (a.isInsert === b.isInsert ? (a.isInsert ? rk(a.q.table_name) - rk(b.q.table_name) : rk(b.q.table_name) - rk(a.q.table_name)) : a.isInsert ? -1 : 1));
    const due = withKind.map((x) => x.q);

    let networkDown = false;
    for (const q of due) {
      if (networkDown) break;
      // Never send changes to a row that has an unresolved conflict.
      const blocked = await db.first(
        `SELECT 1 AS x FROM sync_queue WHERE table_name=? AND row_id=? AND status='conflict'`,
        [q.table_name, q.row_id],
      );
      if (blocked) continue;
      // Parent must be on the server first (FK): skip child if its invoice is conflicted/unsynced-and-failed.
      const outcome = await this.pushOne(q);
      if (outcome === 'ok') res.pushed++;
      else if (outcome === 'conflict') res.conflicts++;
      else if (outcome === 'network') {
        res.failed++;
        networkDown = true;
      } else res.failed++;
    }
    return res;
  }

  private async pushOne(q: QueueRow): Promise<'ok' | 'conflict' | 'failed' | 'network' | 'gone'> {
    const { db, clock } = this.o.env;
    const raw = await db.first<Row>(`SELECT * FROM ${q.table_name} WHERE id = ?`, [q.row_id]);
    if (!raw) {
      await db.run(`DELETE FROM sync_queue WHERE id=?`, [q.id]);
      return 'gone';
    }
    const local = decodeRow(q.table_name, raw);
    const sentVersion = Number(local.version);
    await db.run(`UPDATE sync_queue SET status='syncing', updated_at=? WHERE id=?`, [clock.now(), q.id]);

    let result: PushResult;
    try {
      result = await this.o.remote.push(q.table_name, local, Number(raw.server_version));
    } catch (e) {
      await this.scheduleRetry(q, (e as Error).message);
      return 'network';
    }

    switch (result.kind) {
      case 'ok':
        await this.markSynced(q, sentVersion, result.row);
        return 'ok';
      case 'exists':
      case 'stale': {
        // Either a lost-response replay (server already has OUR data) or a real divergence.
        if (result.row && business(q.table_name, result.row) === business(q.table_name, local)) {
          await this.markSynced(q, sentVersion, result.row);
          return 'ok';
        }
        await this.markConflict(q, local, result.row, result.kind === 'exists' ? 'id_exists_with_different_data' : 'modified_on_another_device');
        return 'conflict';
      }
      case 'rejected': {
        const duplicateNumber = result.code === '23505' && /invoice/i.test(result.message);
        const immutable = result.code === 'P0001';
        if (duplicateNumber || immutable) {
          await this.markConflict(q, local, null, duplicateNumber ? 'duplicate_invoice_number' : 'issued_invoice_is_immutable');
          return 'conflict';
        }
        // A parent row the cloud does not have (for example after the cloud was cleared while this phone still
        // remembers it as uploaded): send the parent again as a new row, then retry this one.
        if (result.code === '23503') {
          const resent = await this.resendMissingParents(q.table_name, local);
          await this.scheduleRetry(q, `${result.code}: ${result.message}${resent ? ' (sending the missing parent again)' : ''}`, false);
          if (resent) await db.run(`UPDATE sync_queue SET next_attempt_at=NULL WHERE id=?`, [q.id]);
          return 'failed';
        }
        // The cloud database is missing a table or column (migration not applied yet): retry later instead of giving up for good.
        const cloudOutdated = ['PGRST204', 'PGRST205', '42P01', '42703'].includes(result.code);
        await this.scheduleRetry(q, `${result.code}: ${result.message}`, !cloudOutdated);
        return 'failed';
      }
    }
  }

  private async markSynced(q: QueueRow, sentVersion: number, serverRow: Plain): Promise<void> {
    const { db, clock } = this.o.env;
    await db.transaction(async () => {
      const cur = await db.first<Row>(`SELECT version FROM ${q.table_name} WHERE id=?`, [q.row_id]);
      const unchangedSince = cur && Number(cur.version) === sentVersion;
      await db.run(
        `UPDATE ${q.table_name} SET server_version=?, last_synced_at=?` +
          (unchangedSince ? `, sync_status='synced'` : '') +
          ` WHERE id=?`,
        [Number(serverRow.version), clock.now(), q.row_id],
      );
      await db.run(`DELETE FROM sync_queue WHERE id=?`, [q.id]);
    });
  }

  /** Queue every locally known parent (`xxx_id` columns) for upload as a brand-new row. Returns true if any was queued. */
  private async resendMissingParents(table: string, row: Plain): Promise<boolean> {
    const { db, clock, uuid } = this.o.env;
    let any = false;
    for (const [col, val] of Object.entries(row)) {
      if (!col.endsWith('_id') || col === 'user_id' || typeof val !== 'string' || !val) continue;
      const base = col.slice(0, -3);
      const parent = TABLES.find((t) => t.name === `${base}s` || t.name === `${base}es` || t.name === base.replace(/y$/, 'ies'));
      if (!parent || parent.name === table) continue;
      const p = await db.first<Row>(`SELECT id, version FROM ${parent.name} WHERE id=?`, [val]);
      if (!p) continue;
      await db.run(`UPDATE ${parent.name} SET server_version=0, sync_status='pending' WHERE id=?`, [val]);
      const now = clock.now();
      await db.run(`DELETE FROM sync_queue WHERE table_name=? AND row_id=? AND status IN ('pending','failed')`, [parent.name, val]);
      await db.run(
        `INSERT INTO sync_queue (id, table_name, row_id, op, idempotency_key, status, attempts, created_at, updated_at)
         VALUES (?,?,?,?,?, 'pending', 0, ?, ?) ON CONFLICT(idempotency_key) DO UPDATE SET status='pending', attempts=0, next_attempt_at=NULL`,
        [uuid(), parent.name, val, 'upsert', `${val}:${Number(p.version)}:resend`, now, now],
      );
      any = true;
    }
    return any;
  }

  private async scheduleRetry(q: QueueRow, message: string, permanent = false): Promise<void> {
    const { db, clock } = this.o.env;
    const attempts = q.attempts + 1;
    const exhausted = permanent || attempts >= MAX_AUTO_ATTEMPTS;
    const next = exhausted ? null : new Date(new Date(clock.now()).getTime() + backoffMs(attempts)).toISOString();
    await db.run(
      `UPDATE sync_queue SET status='failed', attempts=?, next_attempt_at=?, last_error=?, updated_at=? WHERE id=?`,
      [attempts, next ?? '9999-12-31T00:00:00.000Z', message.slice(0, 500), clock.now(), q.id],
    );
    await db.run(`UPDATE ${q.table_name} SET sync_status='failed' WHERE id=? AND sync_status<>'conflict'`, [q.row_id]);
    await this.logError(q.table_name, q.row_id, message);
  }

  private async markConflict(q: QueueRow, local: Plain, server: Plain | null, reason: string): Promise<void> {
    const { db, clock, uuid } = this.o.env;
    await db.transaction(async () => {
      await db.run(`UPDATE sync_queue SET status='conflict', last_error=?, updated_at=? WHERE id=?`, [reason, clock.now(), q.id]);
      await db.run(`UPDATE ${q.table_name} SET sync_status='conflict' WHERE id=?`, [q.row_id]);
      await db.run(
        `INSERT INTO sync_conflicts (id, table_name, row_id, local_json, server_json, reason, created_at)
         VALUES (?,?,?,?,?,?,?)`,
        [uuid(), q.table_name, q.row_id, JSON.stringify(local), server ? JSON.stringify(server) : null, reason, clock.now()],
      );
    });
    await this.logError(q.table_name, q.row_id, `conflict: ${reason}`);
  }

  // ------------------------------------------------------------------ pull
  async pull(): Promise<number> {
    const { db } = this.o.env;
    let applied = 0;
    let clean = true;
    for (const def of [...TABLES].sort((a, b) => a.rank - b.rank)) {
      // One table that cannot be read (for example a migration not applied in the cloud yet) must not stop the tables after it.
      try {
        for (;;) {
          const cursor = (await db.first<{ value: string }>(`SELECT value FROM sync_state WHERE key=?`, [`cursor:${def.name}`]))?.value ?? null;
          const rows = await this.o.remote.pullSince(def.name, cursor, PAGE);
          if (rows.length === 0) break;
          for (const r of rows) {
            // One row that clashes with local data (for example a duplicate setting) is logged and skipped, never blocks the rest.
            try { if (await this.applyRemote(def.name, r)) applied++; } catch (e) {
              clean = false;
              await this.logError(def.name, String(r.id ?? ''), `pull skipped a row: ${(e as Error).message}`);
            }
          }
          const last = rows[rows.length - 1]!.updated_at as string;
          await db.run(`INSERT INTO sync_state (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, [`cursor:${def.name}`, last]);
          if (rows.length < PAGE || last === cursor) break;
        }
      } catch (e) {
        // A real network problem stops the whole pull (every table would fail the same way); a missing table or column only skips this table.
        if (!/does not exist|schema cache|could not find|PGRST20[45]|42P01|42703/i.test((e as Error).message)) throw e;
        clean = false;
        await this.logError(def.name, null, `cloud table ${def.name} is out of date: ${(e as Error).message}`);
      }
    }
    if (!clean) return applied;
    await db.run(
      `INSERT INTO sync_state (key,value) VALUES ('last_synced_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`,
      [this.o.env.clock.now()],
    );
    return applied;
  }

  /** Returns true if local data changed. Never enqueues. */
  private async applyRemote(table: string, server: Plain): Promise<boolean> {
    const { db, clock, uuid, userId } = this.o.env;
    if (server.user_id !== userId) return false; // defence in depth on top of RLS
    const raw = await db.first<Row>(`SELECT * FROM ${table} WHERE id=?`, [server.id as string]);
    const serverVersion = Number(server.version);
    const write = async (syncStatus: string) => {
      const enc = encodeRow(table, server);
      const names = Object.keys(enc);
      const updates = names.filter((n) => n !== 'id').map((n) => `${n}=excluded.${n}`).join(',');
      await db.run(
        `INSERT INTO ${table} (${names.join(',')}, sync_status, server_version, last_synced_at)
         VALUES (${names.map(() => '?').join(',')}, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET ${updates}, sync_status=excluded.sync_status,
           server_version=excluded.server_version, last_synced_at=excluded.last_synced_at`,
        [...names.map((n) => enc[n]!), syncStatus, serverVersion, clock.now()],
      );
    };

    if (!raw) {
      await db.transaction(() => write('synced'));
      return true;
    }
    if (serverVersion <= Number(raw.server_version)) return false; // already have it
    if (raw.sync_status === 'synced') {
      await db.transaction(() => write('synced'));
      return true;
    }
    // Local has unsynced edits AND the server moved on.
    const local = decodeRow(table, raw);
    if (business(table, local) === business(table, server)) {
      await db.transaction(async () => {
        await db.run(`UPDATE ${table} SET sync_status='synced', server_version=?, last_synced_at=? WHERE id=?`, [serverVersion, clock.now(), raw.id as string]);
        await db.run(`DELETE FROM sync_queue WHERE table_name=? AND row_id=?`, [table, raw.id as string]);
      });
      return true;
    }
    await db.transaction(async () => {
      await db.run(`UPDATE ${table} SET sync_status='conflict' WHERE id=?`, [raw.id as string]);
      await db.run(`UPDATE sync_queue SET status='conflict', last_error='modified_on_another_device' WHERE table_name=? AND row_id=?`, [table, raw.id as string]);
      await db.run(
        `INSERT INTO sync_conflicts (id, table_name, row_id, local_json, server_json, reason, created_at) VALUES (?,?,?,?,?,?,?)`,
        [uuid(), table, raw.id as string, JSON.stringify(local), JSON.stringify(server), 'modified_on_another_device', clock.now()],
      );
    });
    return false;
  }

  // ------------------------------------------------------------------ conflicts
  /**
   * keep_server: discard local edit. keep_local: re-queue local data on top of the server
   * version (refused for issued invoices: their financial data is never overwritten).
   */
  async resolveConflict(conflictId: string, choice: 'keep_server' | 'keep_local' | 'discard_local'): Promise<void> {
    const { db, clock } = this.o.env;
    const c = await db.first<Row>(`SELECT * FROM sync_conflicts WHERE id=? AND resolved_at IS NULL`, [conflictId]);
    if (!c) throw new Error('Conflict not found or already resolved');
    const table = c.table_name as string;
    const rowId = c.row_id as string;
    const server = c.server_json ? (JSON.parse(c.server_json as string) as Plain) : null;

    if (choice === 'discard_local') {
      // The cloud refused this record and holds no copy. Drop it on this phone and from the upload queue so it stops blocking.
      if (server) throw new Error('The cloud has a copy of this record. Choose which version to keep instead.');
      if (table === 'invoices') throw new Error('An issued invoice cannot be discarded. Open it and renumber it instead.');
      await db.transaction(async () => {
        await db.run(`UPDATE ${table} SET deleted_at=?, sync_status='synced' WHERE id=?`, [clock.now(), rowId]);
        await db.run(`DELETE FROM sync_queue WHERE table_name=? AND row_id=?`, [table, rowId]);
        await db.run(`UPDATE sync_conflicts SET resolved_at=? WHERE id=?`, [clock.now(), conflictId]);
      });
      return;
    }

    if (choice === 'keep_server') {
      if (!server) throw new Error('No server copy exists to keep');
      await db.transaction(async () => {
        const enc = encodeRow(table, server);
        const names = Object.keys(enc).filter((n) => n !== 'id');
        await db.run(
          `UPDATE ${table} SET ${names.map((n) => `${n}=?`).join(',')}, sync_status='synced', server_version=?, last_synced_at=? WHERE id=?`,
          [...names.map((n) => enc[n]!), Number(server.version), clock.now(), rowId],
        );
        await db.run(`DELETE FROM sync_queue WHERE table_name=? AND row_id=?`, [table, rowId]);
        await db.run(`UPDATE sync_conflicts SET resolved_at=? WHERE id=?`, [clock.now(), conflictId]);
      });
      return;
    }

    if (table === 'invoices') {
      const local = JSON.parse(c.local_json as string) as Plain;
      if (local.status !== 'draft') {
        throw new Error('Issued invoices cannot overwrite the cloud copy. Keep the cloud version or renumber/cancel.');
      }
    }
    if (!server) throw new Error('A rejected record must be fixed (e.g. renumbered) rather than force-kept');
    await db.transaction(async () => {
      await db.run(`UPDATE ${table} SET server_version=?, sync_status='pending' WHERE id=?`, [Number(server.version), rowId]);
      await db.run(`UPDATE sync_queue SET status='pending', attempts=0, next_attempt_at=NULL, last_error=NULL WHERE table_name=? AND row_id=? AND status='conflict'`, [table, rowId]);
      await db.run(`UPDATE sync_conflicts SET resolved_at=? WHERE id=?`, [clock.now(), conflictId]);
    });
  }

  /** Manual "retry now": clears backoff on failed entries. */
  async retryFailed(): Promise<void> {
    await this.o.env.db.run(
      `UPDATE sync_queue SET status='pending', attempts=0, next_attempt_at=NULL WHERE status='failed'`,
    );
  }

  private async logError(table: string | null, rowId: string | null, message: string): Promise<void> {
    const { db, clock, uuid } = this.o.env;
    await db.run(`INSERT INTO sync_errors (id, table_name, row_id, message, created_at) VALUES (?,?,?,?,?)`, [uuid(), table, rowId, message.slice(0, 500), clock.now()]);
  }
}

export async function getSyncStatus(db: StoreEnv['db']): Promise<{
  pending: number; failed: number; conflicts: number; lastSyncedAt: string | null;
}> {
  const c = async (s: string) => (await db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM sync_queue WHERE status IN (${s})`))?.n ?? 0;
  return {
    pending: await c(`'pending','syncing'`),
    failed: await c(`'failed'`),
    conflicts: await c(`'conflict'`),
    lastSyncedAt: (await db.first<{ value: string }>(`SELECT value FROM sync_state WHERE key='last_synced_at'`))?.value ?? null,
  };
}
