import { AppError } from '@/lib/errors';

/**
 * Public demo mode (BUDGIE_DEMO=1). The app runs on a throwaway in-memory database filled with made-up people and
 * numbers, ignores any real database or API keys in the environment, and turns off everything that uploads files,
 * calls paid AI services or changes accounts. Nothing here is real data.
 */
export const isDemo = (): boolean => process.env.BUDGIE_DEMO === '1';

export const DEMO_PROFILE = 'Demo';
/** Cookie that marks a visitor as using the demo profile (the public demo has no real sessions). */
export const DEMO_COOKIE = 'budgie_demo';

export function demoBlocked(what: string): void {
  if (isDemo()) throw new AppError(`${what} is turned off in the public demo.`);
}

/** The most transactions a demo visitor can add in total, so the public demo can't be filled up. */
export const DEMO_MAX_TRANSACTIONS = 3000;
