import { createClient, type Client, type InStatement, type ResultSet, type Transaction } from '@libsql/client';
import { cache } from 'react';
import { chmodSync, closeSync, mkdirSync, openSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { migrate } from './migrations';

/**
 * The database is libsql (SQLite): a local file for development and tests, a Turso database when hosted.
 * Every call is async because a hosted database is reached over the network.
 * The shape (`prepare(...).get/all/run`, `transaction`) follows the old synchronous better-sqlite3 code on purpose.
 */
export interface RunResult { changes: number; lastInsertRowid: number }

export interface Stmt {
  get(...args: unknown[]): Promise<unknown>;
  all(...args: unknown[]): Promise<unknown[]>;
  run(...args: unknown[]): Promise<RunResult>;
}

export interface Db {
  /** Where the data lives: a file path for a local database, or the Turso URL. */
  readonly name: string;
  readonly isLocalFile: boolean;
  prepare(sql: string): Stmt;
  /** Runs one or several SQL statements that take no parameters. */
  exec(sql: string): Promise<void>;
  /** Sends several statements in one trip, all-or-nothing. Much faster than one by one on a hosted database. */
  batch(statements: { sql: string; args?: unknown[] }[]): Promise<void>;
  /** Runs `fn` as one all-or-nothing unit. Use the `db` it receives: that is the one inside the transaction. */
  transaction<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  pragma(text: string, opts?: { simple?: boolean }): Promise<any>;
  /** Saves a consistent copy to a local file (local databases only). */
  backupTo(file: string): Promise<void>;
  close(): void;
}

type Executor = Pick<Client, 'execute' | 'executeMultiple'> | Pick<Transaction, 'execute' | 'executeMultiple'>;

// libsql accepts a spread list or a single array, like the old code did
const flat = (args: unknown[]) => (args.length === 1 && Array.isArray(args[0]) ? (args[0] as unknown[]) : args) as any[];
const plain = (rs: ResultSet) => rs.rows.map((r) => ({ ...r }));

/** Set BUDGIE_SQL_LOG=1 to print every statement with its time (to find slow pages). */
const LOG = process.env.BUDGIE_SQL_LOG === '1';

class LibsqlDb implements Db {
  private depth = 0;
  constructor(
    readonly name: string,
    readonly isLocalFile: boolean,
    private readonly client: Client,
    private ex: Executor,
    private readonly ready: Promise<void> | null,
    private readonly inTx = false,
  ) {}

  private async run_(stmt: InStatement): Promise<ResultSet> {
    if (this.ready) await this.ready;
    if (!LOG) return this.ex.execute(stmt);
    const t = performance.now();
    const out = await this.ex.execute(stmt);
    console.log(`[sql ${Math.round(performance.now() - t)}ms] ${(typeof stmt === 'string' ? stmt : stmt.sql).replace(/\s+/g, ' ').slice(0, 110)} ${typeof stmt === 'string' ? '' : JSON.stringify(stmt.args)}`);
    return out;
  }

  prepare(sql: string): Stmt {
    return {
      get: async (...a) => plain(await this.run_({ sql, args: flat(a) }))[0],
      all: async (...a) => plain(await this.run_({ sql, args: flat(a) })),
      run: async (...a) => {
        const r = await this.run_({ sql, args: flat(a) });
        return { changes: r.rowsAffected, lastInsertRowid: Number(r.lastInsertRowid ?? 0) };
      },
    };
  }

  async exec(sql: string): Promise<void> {
    if (this.ready) await this.ready;
    await this.ex.executeMultiple(sql);
  }

  async batch(statements: { sql: string; args?: unknown[] }[]): Promise<void> {
    if (!statements.length) return;
    if (this.ready) await this.ready;
    if (this.inTx) { for (const st of statements) await this.ex.execute({ sql: st.sql, args: flat(st.args ?? []) }); return; }
    await this.client.batch(statements.map((st) => ({ sql: st.sql, args: flat(st.args ?? []) })), 'write');
  }

  async pragma(text: string, opts?: { simple?: boolean }): Promise<any> {
    const rows = plain(await this.run_(`PRAGMA ${text}`));
    return opts?.simple ? (rows[0] ? Object.values(rows[0])[0] : undefined) : rows;
  }

  async transaction<T>(fn: (db: Db) => Promise<T>): Promise<T> {
    if (this.inTx) {
      // nested: a savepoint, so an inner failure undoes only the inner part, like before
      const name = `sp${++this.depth}`;
      await this.ex.execute(`SAVEPOINT ${name}`);
      try {
        const out = await fn(this);
        await this.ex.execute(`RELEASE ${name}`);
        return out;
      } catch (e) {
        await this.ex.execute(`ROLLBACK TO ${name}`);
        await this.ex.execute(`RELEASE ${name}`);
        throw e;
      } finally { this.depth--; }
    }
    if (this.ready) await this.ready;
    const tx = await this.begin();
    const inner = new LibsqlDb(this.name, this.isLocalFile, this.client, tx, null, true);
    try {
      const out = await fn(inner);
      await tx.commit();
      return out;
    } catch (e) {
      try { await tx.rollback(); } catch { /* already closed */ }
      throw e;
    } finally { tx.close(); }
  }

  /**
   * Starts a write transaction. On a local file another connection (the app and a script, say) may hold the lock for a moment,
   * and a transaction's own connection does not wait for it, so try again for a few seconds before giving up.
   */
  private async begin(): Promise<Transaction> {
    const until = Date.now() + 8000;
    for (let wait = 20; ; wait = Math.min(wait * 2, 400)) {
      try { return await this.client.transaction('write'); } catch (e) {
        const busy = (e as { code?: string }).code === 'SQLITE_BUSY' || /database is locked/i.test(String((e as Error).message));
        if (!busy || Date.now() > until) throw e;
        await new Promise((r) => setTimeout(r, wait));
      }
    }
  }

  async backupTo(file: string): Promise<void> {
    if (!this.isLocalFile) throw new Error('A copy to a file works only for a local database.');
    await this.run_(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  }

  close(): void { this.client.close(); }
}

/** `:memory:`, a file path, `file:…` or a `libsql://…` URL (with a token). */
export function openDb(target: string, authToken?: string): Db {
  const remote = /^(libsql|https?|wss?):/.test(target);
  const memory = target === ':memory:';
  let url = target;
  if (!remote && !memory) {
    const path = target.startsWith('file:') ? target.slice(5) : target;
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    url = `file:${path}`;
  }
  const client = createClient({ url, authToken });
  if (!remote && !memory) {
    // The database holds personal finances: make sure only this user can read it (the file is created on first use).
    try { const f = url.slice(5); closeSync(openSync(f, 'a', 0o600)); chmodSync(f, 0o600); } catch { /* best effort */ }
  }
  const local = !remote;
  const ready = (async () => {
    if (!remote) await client.execute('PRAGMA busy_timeout = 5000');
    if (!remote && !memory) await client.execute('PRAGMA journal_mode = WAL');
    await client.execute('PRAGMA foreign_keys = ON');
    await migrate(new LibsqlDb(target, local, client, client, null));
  })();
  ready.catch(() => { /* reported by the first statement that waits for it */ });
  return new LibsqlDb(remote ? target.replace(/\?.*$/, '') : memory ? ':memory:' : url.slice(5), local, client, client, ready);
}

/**
 * One per web request. Pages ask for the same data in several places, and every query to a hosted database is a trip over the
 * network, so an identical read inside one request runs once. Any write (or transaction) forgets what was read.
 * Results are copied on the way out, so code that changes a returned list cannot change what others receive.
 */
class RequestDb implements Db {
  private memo = new Map<string, Promise<unknown>>();
  constructor(private readonly root: Db) {}
  get name() { return this.root.name; }
  get isLocalFile() { return this.root.isLocalFile; }

  private forget() { this.memo.clear(); }

  private async cached<T>(kind: 'g' | 'a', sql: string, args: unknown[], load: () => Promise<T>): Promise<T> {
    const key = `${kind}|${sql}|${JSON.stringify(args)}`;
    let p = this.memo.get(key) as Promise<T> | undefined;
    if (!p) {
      p = load();
      this.memo.set(key, p);
      p.catch(() => { if (this.memo.get(key) === p) this.memo.delete(key); });
    }
    return structuredClone(await p);
  }

  prepare(sql: string): Stmt {
    const st = this.root.prepare(sql);
    const read = /^\s*(SELECT|WITH)\b/i.test(sql) && !/\bRETURNING\b/i.test(sql);
    return {
      get: (...a) => (read ? this.cached('g', sql, a, () => st.get(...a)) : st.get(...a)),
      all: (...a) => (read ? this.cached('a', sql, a, () => st.all(...a)) : st.all(...a)),
      run: async (...a) => { this.forget(); try { return await st.run(...a); } finally { this.forget(); } },
    };
  }
  async exec(sql: string) { this.forget(); try { await this.root.exec(sql); } finally { this.forget(); } }
  async batch(statements: { sql: string; args?: unknown[] }[]) { this.forget(); try { await this.root.batch(statements); } finally { this.forget(); } }
  async transaction<T>(fn: (db: Db) => Promise<T>): Promise<T> { this.forget(); try { return await this.root.transaction(fn); } finally { this.forget(); } }
  pragma(text: string, opts?: { simple?: boolean }) { return this.root.pragma(text, opts); }
  backupTo(file: string) { return this.root.backupTo(file); }
  close() { this.root.close(); }
}

// Reuse one connection, including across hot reloads in development.
const g = globalThis as unknown as { __budgieDb?: Db };

function rootDb(): Db {
  if (!g.__budgieDb) {
    // The public demo never touches a real database, whatever else is configured.
    const remote = process.env.BUDGIE_DEMO === '1' ? undefined : process.env.TURSO_DATABASE_URL;
    g.__budgieDb = process.env.BUDGIE_DEMO === '1' ? openDb(':memory:') : remote
      ? openDb(remote, process.env.TURSO_AUTH_TOKEN)
      : openDb(process.env.BUDGET_DB ?? resolve(process.cwd(), 'data', 'budget.db'));
  }
  return g.__budgieDb;
}

// React's cache() lasts for one request on the server, so every getDb() call in a request shares one RequestDb.
/** A fresh per-request wrapper around a database (exported for tests). */
export const scopeToRequest = (root: Db): Db => new RequestDb(root);
const forRequest = cache((root: Db) => scopeToRequest(root));

export function getDb(): Db {
  return forRequest(rootDb());
}
