import type { Db } from './client';

/** transactions.split_id and splits.payer_tx_id point at each other: transactions go first with split_id empty, and it is linked at the end. */
const LATER: Record<string, string> = { transactions: 'split_id' };
/** Never copied: everyone logs in again, and each database tracks its own schema versions. */
const SKIP = new Set(['sessions', 'schema_migrations', 'login_attempts']);
const CHUNK = 150;

/**
 * Copies every table from one database into another that has the same schema and is empty.
 * Used to move a local file into Turso, and to save a Turso database into a local file.
 * Returns a line per table, and throws if any table ends up with a different number of rows.
 */
export async function copyAll(from: Db, to: Db, log: (line: string) => void = () => {}): Promise<number> {
  const existing = (await to.prepare('SELECT COUNT(*) AS n FROM profiles').get()) as { n: number };
  if (existing.n > 0) throw new Error('The target database already has profiles. Nothing was copied (this only fills an empty database).');

  const tables = ((await from.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) as { name: string }[]).map((t) => t.name).filter((t) => !SKIP.has(t));
  const deps = new Map<string, string[]>();
  for (const t of tables) deps.set(t, ((await from.prepare(`PRAGMA foreign_key_list(${t})`).all()) as { table: string }[]).map((r) => r.table).filter((x) => x !== t && !(t in LATER && x === 'splits')));
  // parents before children, so every foreign key finds its row
  const order: string[] = [];
  while (order.length < tables.length) {
    const next = tables.find((t) => !order.includes(t) && (deps.get(t) ?? []).every((d) => order.includes(d) || !tables.includes(d)));
    if (!next) throw new Error('Could not order the tables (circular reference).');
    order.push(next);
  }

  let total = 0;
  for (const t of order) {
    const rows = (await from.prepare(`SELECT * FROM ${t}`).all()) as Record<string, unknown>[];
    if (!rows.length) continue;
    const cols = Object.keys(rows[0]);
    const later = LATER[t];
    const sql = `INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
    for (let i = 0; i < rows.length; i += CHUNK) {
      await to.batch(rows.slice(i, i + CHUNK).map((r) => ({ sql, args: cols.map((c) => (c === later ? null : r[c] ?? null)) })));
    }
    total += rows.length;
    log(`${t}: ${rows.length}`);
  }
  for (const [t, col] of Object.entries(LATER)) {
    const rows = (await from.prepare(`SELECT id, ${col} AS v FROM ${t} WHERE ${col} IS NOT NULL`).all()) as { id: number; v: number }[];
    for (let i = 0; i < rows.length; i += CHUNK) await to.batch(rows.slice(i, i + CHUNK).map((r) => ({ sql: `UPDATE ${t} SET ${col} = ? WHERE id = ?`, args: [r.v, r.id] })));
    log(`${t}.${col}: linked ${rows.length}`);
  }

  for (const t of order) {
    const a = ((await from.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()) as { n: number }).n;
    const b = ((await to.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()) as { n: number }).n;
    if (a !== b) throw new Error(`Mismatch in ${t}: ${a} rows in the source, ${b} in the copy.`);
  }
  return total;
}
