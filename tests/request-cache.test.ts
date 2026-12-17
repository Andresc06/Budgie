import { describe, it, expect } from 'vitest';
import { openDb, scopeToRequest, type Db } from '@/lib/db/client';

/** Counts how many statements really reach the database. */
function counting(db: Db) {
  const stats = { reads: 0 };
  const wrapped: Db = {
    ...db,
    name: db.name,
    isLocalFile: db.isLocalFile,
    prepare: (sql) => {
      const st = db.prepare(sql);
      return { get: (...a) => { stats.reads++; return st.get(...a); }, all: (...a) => { stats.reads++; return st.all(...a); }, run: (...a) => st.run(...a) };
    },
    exec: (s) => db.exec(s), batch: (s) => db.batch(s), transaction: (f) => db.transaction(f), pragma: (t, o) => db.pragma(t, o), backupTo: (f) => db.backupTo(f), close: () => db.close(),
  };
  return { wrapped, stats };
}

const setup = async () => {
  const db = openDb(':memory:');
  await db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, n INTEGER)');
  await db.prepare('INSERT INTO t (n) VALUES (1)').run();
  const { wrapped, stats } = counting(db);
  return { scoped: scopeToRequest(wrapped), stats };
};

describe('one request, one trip per identical read', () => {
  it('runs the same read once and the same rows come back each time', async () => {
    const { scoped, stats } = await setup();
    const q = scoped.prepare('SELECT * FROM t WHERE n = ?');
    const a = await q.all(1); const b = await q.all(1); const c = await scoped.prepare('SELECT * FROM t WHERE n = ?').all(1);
    expect(stats.reads).toBe(1);
    expect(a).toEqual(b); expect(b).toEqual(c);
    await q.all(2); // other arguments are a different read
    expect(stats.reads).toBe(2);
  });

  it('forgets everything after a write, so a later read sees the change', async () => {
    const { scoped, stats } = await setup();
    expect(await scoped.prepare('SELECT COUNT(*) AS c FROM t').get()).toEqual({ c: 1 });
    await scoped.prepare('INSERT INTO t (n) VALUES (2)').run();
    expect(await scoped.prepare('SELECT COUNT(*) AS c FROM t').get()).toEqual({ c: 2 });
    await scoped.transaction(async (db) => { await db.prepare('INSERT INTO t (n) VALUES (3)').run(); });
    expect(await scoped.prepare('SELECT COUNT(*) AS c FROM t').get()).toEqual({ c: 3 });
    expect(stats.reads).toBe(3);
  });

  it('gives each caller its own copy, so changing a list cannot change what others see', async () => {
    const { scoped } = await setup();
    const first = (await scoped.prepare('SELECT * FROM t').all()) as { n: number }[];
    first.pop(); first.push({ n: 99 });
    expect(await scoped.prepare('SELECT * FROM t').all()).toEqual([{ id: 1, n: 1 }]);
  });
});
