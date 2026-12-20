import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { MIGRATIONS } from '../migrations';
import { TABLES, allCols } from '../schema';

const dir = join(__dirname, '../../../supabase/migrations');
const pg = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
  .map((f) => readFileSync(join(dir, f), 'utf8')).join('\n').toLowerCase();
const sqlite = MIGRATIONS.map((m) => m.sql).join('\n').toLowerCase();

function block(sql: string, header: RegExp): string {
  const m = header.exec(sql);
  if (!m) throw new Error(`table not found: ${header}`);
  const start = m.index;
  const end = sql.indexOf('\n);', start);
  return sql.slice(start, end);
}

/** Column is declared in CREATE TABLE, or added later with ALTER TABLE ... ADD COLUMN. */
function hasColumn(sql: string, table: string, createHeader: RegExp, col: string): boolean {
  const re = new RegExp(`(^|[\\s,(])${col}\\s+[a-z]`, 'm');
  if (re.test(block(sql, createHeader))) return true;
  const alter = new RegExp(`alter table (public\\.)?(saibiz_)?${table}\\b[^;]*add column (if not exists )?${col}\\s+[a-z]`);
  return alter.test(sql);
}

describe('schema registry matches both migrations', () => {
  for (const t of TABLES) {
    it(`${t.name}: every synced column exists in SQLite and Postgres`, () => {
      for (const col of Object.keys(allCols(t))) {
        const inPg = hasColumn(pg, t.name, new RegExp(`create table public\\.saibiz_${t.name} \\(`), col);
        const inSq = hasColumn(sqlite, t.name, new RegExp(`create table ${t.name} \\(`), col);
        expect(`${t.name}.${col} pg:${inPg}`).toBe(`${t.name}.${col} pg:true`);
        expect(`${t.name}.${col} sqlite:${inSq}`).toBe(`${t.name}.${col} sqlite:true`);
      }
    });
  }

  it('every user-owned table has RLS enabled with owner policies', () => {
    for (const t of TABLES) {
      expect(pg).toContain(`'saibiz_${t.name}'`); // listed in the RLS loop
    }
    expect(pg).toContain('user_id = auth.uid()');
    expect(pg).not.toMatch(/for delete/); // no client hard-deletes
  });
});
