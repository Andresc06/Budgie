import type { Db } from '@/lib/db/client';

/**
 * Whether every profile must have a password. A hosted database is reachable by anyone who finds the address, so there
 * a password is always required. A local file stays optional. BUDGIE_REQUIRE_PASSWORD=1 forces it on, =0 forces it off.
 */
export function passwordsRequired(db: Db): boolean {
  const setting = process.env.BUDGIE_REQUIRE_PASSWORD;
  if (setting === '1') return true;
  if (setting === '0') return false;
  return !db.isLocalFile;
}

export const PASSWORD_REQUIRED_MESSAGE = 'A password is required here. Choose one with at least 8 characters.';
export const NO_PASSWORD_LOGIN_MESSAGE = 'This profile has no password, and passwords are required on the hosted site. Whoever runs Budgie can set one with npm run reset-password.';
