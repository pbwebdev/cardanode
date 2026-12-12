// Minimal D1 look-alike over node:sqlite, so the real SQL (json_each, ON CONFLICT,
// meta.changes) runs in unit tests. Only the calls the Worker uses.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
export const MIGRATION = readFileSync(join(here, '../../migrations/0001_init.sql'), 'utf8');

class Stmt {
  constructor(db, sql, params = []) { this.db = db; this.sql = sql; this.params = params; }
  bind(...params) { return new Stmt(this.db, this.sql, params); }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.params);
    return { success: true, results: [], meta: { changes: Number(r.changes) } };
  }
  async all() {
    const results = this.db.prepare(this.sql).all(...this.params).map((x) => ({ ...x }));
    return { success: true, results, meta: {} };
  }
  async first() {
    const row = this.db.prepare(this.sql).get(...this.params);
    return row ? { ...row } : null;
  }
}

export function makeDb() {
  const raw = new DatabaseSync(':memory:');
  raw.exec(MIGRATION);
  return {
    raw,
    prepare: (sql) => new Stmt(raw, sql),
    async batch(stmts) { return Promise.all(stmts.map((s) => s.all())); },
  };
}
