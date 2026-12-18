export const GROUPS = ['Income', 'Expenses', 'Bills', 'Savings', 'Investments', 'Debts'] as const;
export type Group = (typeof GROUPS)[number];

export const PALETTES = ['budgie', 'teal', 'ocean', 'navy', 'plum', 'berry'] as const;
export type PaletteId = (typeof PALETTES)[number];

export const MODES = ['auto', 'light', 'dark'] as const;
export type Mode = (typeof MODES)[number];

export const ACCOUNT_TYPES = ['credit', 'checking', 'savings', 'cash', 'investment'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  credit: 'Credit card',
  checking: 'Checking',
  savings: 'Savings',
  cash: 'Cash',
  investment: 'Investment',
};

export const AVATAR_COLORS = ['#FFD84A', '#8CA0FF', '#FF9E7D', '#7FE0C3', '#FF7DB0', '#C6F24E', '#B98CFF', '#5DB6F5'];

/** The drawings a profile can use as its picture (drawn in src/components/Avatar.tsx; nothing is uploaded). */
export const AVATAR_SYMBOLS = ['bird', 'cat', 'fox', 'owl', 'fish', 'turtle', 'rocket', 'gamepad', 'coffee', 'leaf', 'mountain', 'moon', 'sun', 'bolt', 'star', 'planet'] as const;
export type AvatarSymbol = (typeof AVATAR_SYMBOLS)[number];
export const isAvatarSymbol = (v: unknown): v is AvatarSymbol => typeof v === 'string' && (AVATAR_SYMBOLS as readonly string[]).includes(v);

export const isGroup = (v: unknown): v is Group => typeof v === 'string' && (GROUPS as readonly string[]).includes(v);

/** Statement PDFs read per upload. */
export const MAX_FILES_PER_RUN = 4;
/** Largest single upload we will read (statement PDF, bank CSV or spreadsheet), so one request can't exhaust memory. */
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
