'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { getDb } from '@/lib/db/client';
import { isDemo } from '@/lib/demo-mode';
import { requireProfile } from '@/lib/auth/guard';
import { AppError } from '@/lib/errors';
import { MAX_UPLOAD_BYTES } from '@/lib/constants';
import { seedDefaultCategories } from '@/lib/db/repo/setup';
import { readWorkbook } from '@/lib/xlsx/parse';
import { importBudget, type ImportReport } from '@/lib/xlsx/import';

export interface ImportState {
  error?: string;
  report?: ImportReport;
  fileName?: string;
}

const MAX_BYTES = MAX_UPLOAD_BYTES;

/** Reads an uploaded Budget .xlsx and adds it to the logged-in profile. Safe to repeat. */
export async function importWorkbookAction(_prev: ImportState, formData: FormData): Promise<ImportState> {
  const profile = await requireProfile();
  if (isDemo()) return { error: 'Uploading a spreadsheet is turned off in the public demo.' };
  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) return { error: 'Choose an .xlsx file first.' };
  if (!/\.xlsx$/i.test(file.name)) return { error: 'That is not an .xlsx file. In Google Sheets use File › Download › Microsoft Excel (.xlsx).' };
  if (file.size > MAX_BYTES) return { error: 'That file is too big (the limit is 15 MB).' };
  try {
    const parsed = await readWorkbook(await file.arrayBuffer());
    const report = await importBudget(getDb(), profile.id, parsed);
    revalidatePath('/', 'layout');
    return { report, fileName: file.name };
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    console.error('Import failed', e);
    return { error: 'That file could not be read. Make sure it is your Budget spreadsheet, downloaded as .xlsx.' };
  }
}

export async function startWithDefaultCategoriesAction(): Promise<void> {
  const profile = await requireProfile();
  await seedDefaultCategories(getDb(), profile.id);
  revalidatePath('/', 'layout');
  redirect('/overview');
}
