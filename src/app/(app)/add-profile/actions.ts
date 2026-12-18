'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { getDb } from '@/lib/db/client';
import { isDemo } from '@/lib/demo-mode';
import { requireProfile } from '@/lib/auth/guard';
import { PASSWORD_REQUIRED_MESSAGE, passwordsRequired } from '@/lib/auth/policy';
import { AppError, createProfile } from '@/lib/db/repo/profiles';
import { copySetup, seedDefaultCategories } from '@/lib/db/repo/setup';
import { createAccount } from '@/lib/db/repo/accounts';
import { readWorkbook, type ParsedBudget } from '@/lib/xlsx/parse';
import { importBudget } from '@/lib/xlsx/import';
import { MAX_UPLOAD_BYTES, MODES, PALETTES, type Mode, type PaletteId } from '@/lib/constants';
import type { ActionState } from '@/lib/action-state';

const str = (fd: FormData, k: string) => String(fd.get(k) ?? '');

/** Creates another person's profile (their own budget, password and colors) and sets it up the way you chose. */
export async function createProfileAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  const db = getDb();
  if (isDemo()) return { error: 'Creating profiles is turned off in the public demo.' };
  const name = str(fd, 'name').trim();

  try {
    const password = str(fd, 'password');
    if (password !== str(fd, 'again')) throw new AppError('The two passwords are not the same.');
    const palette = str(fd, 'palette') as PaletteId;
    const mode = str(fd, 'mode') as Mode;
    const start = str(fd, 'start');

    // Read the spreadsheet first, so a bad file stops us before anything is created.
    let parsed: ParsedBudget | null = null;
    if (start === 'xlsx') {
      const file = fd.get('file');
      if (!(file instanceof File) || file.size === 0) throw new AppError('Choose their .xlsx file, or pick another way to start.');
      if (file.size > MAX_UPLOAD_BYTES) throw new AppError('That file is too big (the limit is 15 MB).');
      if (!/\.xlsx$/i.test(file.name)) throw new AppError('That is not an .xlsx file. In Google Sheets use File › Download › Microsoft Excel (.xlsx).');
      try { parsed = await readWorkbook(await file.arrayBuffer()); } catch { throw new AppError('That file could not be read. Make sure it is their Budget spreadsheet, downloaded as .xlsx.'); }
    }

    if (password === '' && passwordsRequired(db)) throw new AppError(PASSWORD_REQUIRED_MESSAGE);
    const created = await createProfile(db, {
      name,
      password,
      avatar: str(fd, 'avatar') || undefined,
      symbol: str(fd, 'symbol') || undefined,
      palette: (PALETTES as readonly string[]).includes(palette) ? palette : 'budgie',
      mode: (MODES as readonly string[]).includes(mode) ? mode : 'auto',
    });

    try {
      if (start === 'copy') {
        await copySetup(db, me.id, created.id, {
          categories: fd.get('copyCategories') === 'on',
          bills: fd.get('copyBills') === 'on',
          goals: fd.get('copyGoals') === 'on',
          budgets: str(fd, 'copyBudgets') === 'copy',
        });
      } else if (start === 'default') {
        await seedDefaultCategories(db, created.id);
      } else if (parsed) {
        await importBudget(db, created.id, parsed);
      }
      const banks = fd.getAll('cardBank').map(String);
      const names = fd.getAll('cardName').map(String);
      for (const [i, n] of names.entries()) {
        if (!n.trim()) continue;
        try { await createAccount(db, created.id, { name: n, type: 'credit', bank: banks[i], importPdfs: true }); } catch (e) { if (!(e instanceof AppError)) throw e; }
      }
    } catch (e) {
      await db.prepare('DELETE FROM profiles WHERE id = ?').run(created.id); // don't leave a half-made profile behind
      throw e;
    }
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    console.error(e);
    return { error: 'Something went wrong, so no profile was created.' };
  }

  revalidatePath('/', 'layout');
  redirect(`/settings?tab=profiles&created=${encodeURIComponent(name)}`);
}
