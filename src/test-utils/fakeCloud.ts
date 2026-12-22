import type { Plain } from '@/db/rowStore';
import { NetworkError, type PushResult, type RemoteApi } from '@/sync/types';

/**
 * In-memory stand-in for Supabase. Mirrors the server rules that matter:
 * per-user isolation (RLS), server-assigned version/updated_at, optimistic concurrency,
 * UNIQUE invoice number, immutability of issued invoices.
 */
export class FakeCloud {
  tables = new Map<string, Map<string, Plain>>();
  online = true;
  /** Simulate: request applied on server but the response is lost. */
  dropNextResponse = false;
  private tick = 0;
  pushLog: string[] = [];

  constructor(private readonly userId: string) {}

  asUser(userId: string): RemoteApi {
    const self = this;
    return {
      async push(table, row, base) { return self.push(userId, table, row, base); },
      async pullSince(table, cursor, limit) { return self.pull(userId, table, cursor, limit); },
    };
  }

  t(name: string) {
    if (!this.tables.has(name)) this.tables.set(name, new Map());
    return this.tables.get(name)!;
  }
  private stamp(): string {
    this.tick++;
    return new Date(Date.UTC(2026, 0, 1, 0, 0, 0, this.tick)).toISOString();
  }

  private async push(userId: string, table: string, row: Plain, base: number): Promise<PushResult> {
    if (!this.online) throw new NetworkError('offline');
    this.pushLog.push(`${table}:${row.id as string}`);
    const rows = this.t(table);
    const id = row.id as string;
    const existing = rows.get(id);
    if (row.user_id !== userId) return { kind: 'rejected', code: '42501', message: 'RLS violation' };
    if (existing && existing.user_id !== userId) return { kind: 'rejected', code: '42501', message: 'RLS violation' };

    if (table === 'invoices' && row.invoice_number) {
      for (const o of rows.values()) {
        if (o.id !== id && o.user_id === userId && o.invoice_number === row.invoice_number && o.fiscal_year === row.fiscal_year && o.company_id === row.company_id && !o.deleted_at) {
          return { kind: 'rejected', code: '23505', message: 'duplicate key value violates invoices_number_uq' };
        }
      }
    }
    // Mirror of the stock_movements.product_id foreign key.
    if (table === 'stock_movements' && row.product_id && !this.t('products').has(row.product_id as string)) {
      return { kind: 'rejected', code: '23503', message: 'violates foreign key constraint saibiz_stock_movements_product_id_fkey' };
    }
    // Mirror of the guard_issued_children trigger: children of an issued/cancelled invoice cannot be UPDATED.
    if ((table === 'invoice_items' || table === 'invoice_tax_summary') && existing) {
      const parent = this.t('invoices').get(row.invoice_id as string);
      if (parent && parent.status !== 'draft') return { kind: 'rejected', code: 'P0001', message: 'Items of an issued invoice are immutable' };
    }
    // Mirrors of the purchase triggers / unique index.
    if (table === 'purchases' && row.status === 'finalized' && row.supplier_invoice_no && row.supplier_id) {
      for (const o of rows.values()) {
        if (o.id !== id && o.user_id === userId && o.supplier_id === row.supplier_id && o.supplier_invoice_no === row.supplier_invoice_no && o.status === 'finalized' && !o.deleted_at) {
          return { kind: 'rejected', code: '23505', message: 'duplicate key value violates saibiz_purchases_supplier_bill_uq' };
        }
      }
    }
    if (table === 'purchase_items' && existing) {
      const parent = this.t('purchases').get(row.purchase_id as string);
      if (parent && parent.status !== 'draft') {
        const frozen = ['product_id', 'name', 'quantity_milli', 'rate_paise', 'discount_paise', 'gst_rate_bp', 'taxable_paise', 'cgst_paise', 'sgst_paise', 'igst_paise', 'line_total_paise', 'deleted_at'];
        if (frozen.some((k) => (existing[k] ?? null) !== (row[k] ?? null))) return { kind: 'rejected', code: 'P0001', message: 'Items of a finalized purchase are immutable' };
      }
    }
    if (table === 'purchases' && existing && existing.status !== 'draft' && existing.grand_total_paise !== row.grand_total_paise) {
      return { kind: 'rejected', code: 'P0001', message: 'Finalized purchases are immutable' };
    }
    let result: PushResult;
    if (!existing) {
      if (base !== 0) result = { kind: 'stale', row: null };
      else {
        const stored = { ...row, version: 1, updated_at: this.stamp() };
        rows.set(id, stored);
        result = { kind: 'ok', row: stored };
      }
    } else if (base === 0) {
      result = { kind: 'exists', row: existing };
    } else if (Number(existing.version) !== base) {
      result = { kind: 'stale', row: existing };
    } else {
      if (table === 'invoices' && existing.status !== 'draft' && existing.grand_total_paise !== row.grand_total_paise) {
        return { kind: 'rejected', code: 'P0001', message: 'Issued invoices are immutable' };
      }
      const stored = { ...row, user_id: existing.user_id, version: Number(existing.version) + 1, updated_at: this.stamp() };
      rows.set(id, stored);
      result = { kind: 'ok', row: stored };
    }
    if (this.dropNextResponse) {
      this.dropNextResponse = false;
      throw new NetworkError('response lost');
    }
    return result;
  }

  private async pull(userId: string, table: string, cursor: string | null, limit: number): Promise<Plain[]> {
    if (!this.online) throw new NetworkError('offline');
    return [...this.t(table).values()]
      .filter((r) => r.user_id === userId && (!cursor || String(r.updated_at) >= cursor))
      .sort((a, b) => String(a.updated_at).localeCompare(String(b.updated_at)))
      .slice(0, limit);
  }

  /** Test helper: another device edits a row directly on the server. */
  serverEdit(table: string, id: string, patch: Plain): void {
    const cur = this.t(table).get(id)!;
    this.t(table).set(id, { ...cur, ...patch, version: Number(cur.version) + 1, updated_at: this.stamp() });
  }
}
