import type { Db } from '@/lib/db/client';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

/**
 * Slows down password guessing: 5 tries per profile in 15 minutes, then it is locked until the oldest try ages out.
 * Tries are kept in the database, so the limit holds even when a host runs many copies of the app at once.
 * A try is recorded BEFORE the password is checked, so a burst of simultaneous guesses cannot all slip through.
 * Tries that are turned away are not recorded, so someone hammering the login cannot keep you locked out for longer.
 */
export class LoginLimiter {
  constructor(private readonly db: Db) {}

  /** Call before checking a password. `allowed` false means: do not even check it. */
  async attempt(key: string, now = Date.now()): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
    await this.db.prepare('DELETE FROM login_attempts WHERE at <= ?').run(now - WINDOW_MS);
    const mine = await this.db.prepare('INSERT INTO login_attempts (key, at) VALUES (?, ?)').run(key, now);
    const rows = (await this.db.prepare('SELECT id, at FROM login_attempts WHERE key = ? AND at > ? ORDER BY at, id').all(key, now - WINDOW_MS)) as { id: number; at: number }[];
    if (rows.length <= MAX_ATTEMPTS) return { allowed: true, retryAfterSeconds: 0 };
    await this.db.prepare('DELETE FROM login_attempts WHERE id = ?').run(mine.lastInsertRowid); // a turned-away try does not count
    const others = rows.filter((r) => r.id !== mine.lastInsertRowid);
    const unlockAt = others[others.length - MAX_ATTEMPTS].at + WINDOW_MS;
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((unlockAt - now) / 1000)) };
  }

  /** After a right password: forget the earlier tries. */
  async succeed(key: string): Promise<void> {
    await this.db.prepare('DELETE FROM login_attempts WHERE key = ?').run(key);
  }
}
