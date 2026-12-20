import { readFileSync } from 'fs';
import { join } from 'path';
import { MIGRATIONS } from '../migrations';
import { TABLES, allCols } from '../schema';

const pg = readFileSync(join(__dirname, '../../../supabase/migrations/0001_init.sql'), 'utf8').toLowerCase();
const sqlite = MIGRATIONS[0]!.sql.toLowerCase();

function block(sql: string, header: RegExp): string {
  const m = header.exec(sql);
  if (!m) throw new Error(`table not found: ${header}`);
  const start = m.index;
  const end = sql.indexOf('\n);', start);
  return sql.slice(start, end);
}

describe('schema registry matches both migrations', () => {
  for (const t of TABLES) {
    it(`${t.name}: every synced column exists in SQLite and Postgres`, () => {
      const pgBlock = block(pg, new RegExp(`create table public\\.saibiz_${t.name} \\(`));
      const sqBlock = block(sqlite, new RegExp(`create table ${t.name} \\(`));
      for (const col of Object.keys(allCols(t))) {
        const re = new RegExp(`(^|[\\s,(])${col}\\s+[a-z]`, 'm');
        expect(`${t.name}.${col} pg:${re.test(pgBlock)}`).toBe(`${t.name}.${col} pg:true`);
        expect(`${t.name}.${col} sqlite:${re.test(sqBlock)}`).toBe(`${t.name}.${col} sqlite:true`);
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
