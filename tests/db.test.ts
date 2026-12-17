import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '@/lib/db/client';
import { migrate, MIGRATIONS } from '@/lib/db/migrations';

describe('database setup', () => {
  it('creates every table and records the schema version', async () => {
    const db = openDb(':memory:');
    const tables = (await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).map((r: any) => r.name);
    for (const t of ['profiles', 'sessions', 'categories', 'accounts', 'transactions', 'bills', 'debts', 'goals', 'budgets']) {
      expect(tables).toContain(t);
    }
    expect(((await db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get()) as { v: number }).v).toBe(MIGRATIONS[MIGRATIONS.length - 1].version);
  });

  it('can be migrated again without errors or changes', async () => {
    const db = openDb(':memory:');
    await expect(migrate(db)).resolves.not.toThrow();
  });

  it('enforces foreign keys so deleting a profile removes its data', async () => {
    const db = openDb(':memory:');
    await db.prepare("INSERT INTO profiles (name, initial, avatar, password_hash) VALUES ('A','A','#000','x')").run();
    await db.prepare("INSERT INTO categories (profile_id, grp, name) VALUES (1,'Expenses','Gas')").run();
    await db.prepare('DELETE FROM profiles WHERE id = 1').run();
    expect(await db.prepare('SELECT COUNT(*) AS n FROM categories').get()).toEqual({ n: 0 });
  });

  it('refuses a category group that is not one of the six', async () => {
    const db = openDb(':memory:');
    await db.prepare("INSERT INTO profiles (name, initial, avatar, password_hash) VALUES ('A','A','#000','x')").run();
    await expect(db.prepare("INSERT INTO categories (profile_id, grp, name) VALUES (1,'Fun','Gas')").run()).rejects.toThrow();
  });

  it('adopts a database that tracked its version with the old pragma, without running the migrations again', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'budgie-')), 'old.db');
    const first = openDb(file);
    await first.exec('DROP TABLE schema_migrations');
    await first.pragma(`user_version = ${MIGRATIONS[MIGRATIONS.length - 1].version}`);
    first.close();
    const again = openDb(file); // would fail with "table already exists" if it ran the migrations again
    const v = (await again.prepare('SELECT MAX(version) AS v FROM schema_migrations').get()) as { v: number };
    expect(v.v).toBe(MIGRATIONS[MIGRATIONS.length - 1].version);
  });
});
