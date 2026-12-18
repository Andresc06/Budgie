import type { Db } from '@/lib/db/client';
import { hashPassword, validatePassword, verifyPassword } from '@/lib/auth/password';
import { AppError } from '@/lib/errors';
import { LoginLimiter } from '@/lib/auth/ratelimit';
import { AVATAR_COLORS, AVATAR_SYMBOLS, isAvatarSymbol, MODES, PALETTES, type Mode, type PaletteId } from '@/lib/constants';

export { AppError };

export interface Profile {
  id: number;
  name: string;
  initial: string;
  avatar: string;
  /** One of AVATAR_SYMBOLS, or empty to show the initial. */
  symbol: string;
  palette: PaletteId;
  mode: Mode;
  /** The share of income you aim to save, in percent. */
  savingsTargetPct: number;
  /** False when this profile opens with one click (no password). */
  hasPassword: boolean;
  /** Merchant names may be sent to the AI service (off by default). */
  aiShareMerchants: boolean;
}

/** Turns a database row into a Profile. The password hash is deliberately left out. */
export function rowToProfile(row: Record<string, unknown>): Profile {
  return {
    id: row.id as number,
    name: row.name as string,
    initial: row.initial as string,
    avatar: row.avatar as string,
    symbol: (row.symbol as string | undefined) ?? '',
    palette: row.palette as PaletteId,
    mode: row.mode as Mode,
    savingsTargetPct: (row.savings_target_pct as number | undefined) ?? 15,
    hasPassword: row.password_hash === undefined ? true : row.password_hash !== '',
    aiShareMerchants: row.ai_share_merchants === 1,
  };
}

export async function createProfile(
  db: Db,
  input: { name: string; password: string; avatar?: string; symbol?: string; palette?: PaletteId; mode?: Mode },
): Promise<Profile> {
  const name = input.name.trim();
  if (!name) throw new AppError('Enter a name for the profile.');
  // An empty password means this profile has none and opens with one click.
  const passwordProblem = input.password === '' ? null : validatePassword(input.password);
  if (passwordProblem) throw new AppError(passwordProblem);
  if (await db.prepare('SELECT 1 FROM profiles WHERE name = ?').get(name)) {
    throw new AppError('There is already a profile with that name.');
  }
  const count = (await db.prepare('SELECT COUNT(*) AS n FROM profiles').get() as { n: number }).n;
  const hash = input.password === '' ? '' : await hashPassword(input.password);
  const info = await db
    .prepare('INSERT INTO profiles (name, initial, avatar, symbol, password_hash, palette, mode) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(name, name[0].toUpperCase(), input.avatar ?? AVATAR_COLORS[count % AVATAR_COLORS.length], isAvatarSymbol(input.symbol) ? input.symbol : AVATAR_SYMBOLS[count % AVATAR_SYMBOLS.length], hash, input.palette ?? 'budgie', input.mode ?? 'auto');
  return (await getProfile(db, Number(info.lastInsertRowid)))!;
}

export async function getProfile(db: Db, id: number): Promise<Profile | undefined> {
  const row = await db.prepare('SELECT * FROM profiles WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? rowToProfile(row) : undefined;
}

export async function listProfiles(db: Db): Promise<Profile[]> {
  return (await db.prepare('SELECT * FROM profiles ORDER BY id').all() as Record<string, unknown>[]).map(rowToProfile);
}

export async function verifyLogin(db: Db, id: number, password: string): Promise<boolean> {
  const row = await db.prepare('SELECT password_hash FROM profiles WHERE id = ?').get(id) as { password_hash: string } | undefined;
  return row ? await verifyPassword(password, row.password_hash) : false;
}

/**
 * Same check, but counts against the same 5-tries-in-15-minutes limit as the login screen. Use it wherever a password is
 * asked for again (changing it, removing it, deleting a profile), so those forms can't be used to guess without limit.
 */
export async function verifyLoginThrottled(db: Db, id: number, password: string): Promise<boolean> {
  const limiter = new LoginLimiter(db);
  const turn = await limiter.attempt(String(id));
  if (!turn.allowed) {
    const minutes = Math.ceil(turn.retryAfterSeconds / 60);
    throw new AppError(`Too many tries. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`);
  }
  const ok = await verifyLogin(db, id, password);
  if (ok) await limiter.succeed(String(id));
  return ok;
}

export async function changePassword(db: Db, id: number, newPassword: string): Promise<void> {
  const problem = validatePassword(newPassword);
  if (problem) throw new AppError(problem);
  await db.prepare('UPDATE profiles SET password_hash = ? WHERE id = ?').run(await hashPassword(newPassword), id);
}

/** Changes a profile's picture: one of the built-in drawings and a color. */
export async function setAvatar(db: Db, id: number, input: { symbol: string; color: string }): Promise<void> {
  if (!isAvatarSymbol(input.symbol)) throw new AppError('Choose one of the pictures.');
  if (!/^#[0-9a-fA-F]{6}$/.test(input.color)) throw new AppError('Choose one of the colors.');
  await db.prepare('UPDATE profiles SET symbol = ?, avatar = ? WHERE id = ?').run(input.symbol, input.color, id);
}

export async function setAppearance(db: Db, id: number, input: { palette: string; mode: string }): Promise<void> {
  if (!(PALETTES as readonly string[]).includes(input.palette)) throw new AppError('Choose one of the color options.');
  if (!(MODES as readonly string[]).includes(input.mode)) throw new AppError('Choose Auto, Light or Dark.');
  await db.prepare('UPDATE profiles SET palette = ?, mode = ? WHERE id = ?').run(input.palette, input.mode, id);
}

/** Whether "Saved" counts the money you didn't spend, on top of Savings and Investments transactions. */
export async function countsUnspentAsSaved(db: Db, id: number): Promise<boolean> {
  const r = await db.prepare('SELECT count_unspent_as_saved AS v FROM profiles WHERE id = ?').get(id) as { v: number } | undefined;
  return r ? r.v === 1 : true;
}

export async function setCountUnspentAsSaved(db: Db, id: number, on: boolean): Promise<void> {
  await db.prepare('UPDATE profiles SET count_unspent_as_saved = ? WHERE id = ?').run(on ? 1 : 0, id);
}

export async function setSavingsTarget(db: Db, id: number, pct: number): Promise<void> {
  if (!Number.isInteger(pct) || pct < 1 || pct > 90) throw new AppError('Enter a whole percent from 1 to 90.');
  await db.prepare('UPDATE profiles SET savings_target_pct = ? WHERE id = ?').run(pct, id);
}

/** Takes the password away so the profile opens with one click. Needs the current password. */
export async function removePassword(db: Db, id: number, currentPassword: string): Promise<void> {
  if (!(await verifyLoginThrottled(db, id, currentPassword))) throw new AppError('Your current password is not right.');
  await db.prepare("UPDATE profiles SET password_hash = '' WHERE id = ?").run(id);
}

/** Adds a password to a profile that has none. */
export async function addPassword(db: Db, id: number, newPassword: string): Promise<void> {
  const row = await db.prepare('SELECT password_hash FROM profiles WHERE id = ?').get(id) as { password_hash: string } | undefined;
  if (!row) throw new AppError('Profile not found.');
  if (row.password_hash !== '') throw new AppError('This profile already has a password.');
  await changePassword(db, id, newPassword);
}

/**
 * Deletes another profile and everything it owns, in one step (all or nothing).
 * You must type its name, and you can't delete the profile you're using.
 * What stays right for the person who remains: purchases they split with the deleted person count in full again,
 * and entries that were shared with them stay as ordinary entries. Splits and payments between the two are removed.
 */
export async function deleteProfile(db: Db, actingId: number, targetId: number, confirmName: string): Promise<void> {
  if (actingId === targetId) throw new AppError('You can’t delete your own profile while you are using it. Log in as the other profile to delete this one.');
  const target = await getProfile(db, targetId);
  if (!target) throw new AppError('Profile not found.');
  if (confirmName.trim().toLowerCase() !== target.name.trim().toLowerCase()) throw new AppError(`Type the profile’s name (${target.name}) to confirm.`);
  await db.transaction(async (db) => {
        const splits = '(SELECT id FROM splits WHERE payer_id = ? OR other_id = ?)';
        // their share of what the remaining person paid is no longer someone else's: it counts in full again
        await db.prepare(`UPDATE transactions SET other_share_cents = 0, split_id = NULL WHERE profile_id <> ? AND source <> 'shared' AND split_id IN ${splits}`).run(targetId, targetId, targetId);
        // what the deleted person shared with the remaining one stays as an ordinary entry
        await db.prepare(`UPDATE transactions SET source = 'manual', split_id = NULL WHERE profile_id <> ? AND source = 'shared' AND split_id IN ${splits}`).run(targetId, targetId, targetId);
        await db.prepare('DELETE FROM profiles WHERE id = ?').run(targetId); // everything else is removed with it
      });
}

/** Same, but also asks for the profile's password if it has one, and runs `beforeDelete` (a backup) once every check has passed. */
export async function deleteProfileChecked(db: Db, actingId: number, targetId: number, confirmName: string, password = '', beforeDelete?: () => Promise<void>): Promise<void> {
  const target = await getProfile(db, targetId);
  if (target?.hasPassword && !(await verifyLoginThrottled(db, targetId, password))) throw new AppError(`That is not ${target.name}’s password.`);
  // run all the checks first (without deleting) by trying inside a transaction that is rolled back
  try {
    await db.transaction(async (db) => { await deleteProfile(db, actingId, targetId, confirmName); throw new RollbackSignal(); });
  } catch (e) { if (!(e instanceof RollbackSignal)) throw e; }
  if (beforeDelete) await beforeDelete();
  await deleteProfile(db, actingId, targetId, confirmName);
}

class RollbackSignal extends Error {}
