'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { getDb } from '@/lib/db/client';
import { requireProfile } from '@/lib/auth/guard';
import { AppError } from '@/lib/errors';
import { isGroup } from '@/lib/constants';
import { isDemo } from '@/lib/demo-mode';
import { MAX_FILES_PER_RUN, MAX_UPLOAD_BYTES } from '@/lib/constants';
import { runImport, type FileResult } from '@/lib/import/pipeline';
import { getClaudeClient } from '@/lib/import/client';
import { getGeminiClient } from '@/lib/ai/gemini';
import { runCsvImport } from '@/lib/import/csv-pipeline';
import type { ChargeSign, CsvMapping } from '@/lib/import/csv';
import { addStatementToLedger, discardStatement, type RowEdit } from '@/lib/db/repo/statements';
import type { ActionState } from '@/lib/action-state';

export interface ImportRunState {
  error?: string;
  results?: FileResult[];
}

const refresh = () => revalidatePath('/', 'layout');

/** Sends the chosen PDFs to Claude and saves what it reads for you to review. This is the step that costs money. */
export async function importStatementsAction(_prev: ImportRunState, fd: FormData): Promise<ImportRunState> {
  const me = await requireProfile();
  if (isDemo()) return { error: 'Uploading statements is turned off in the public demo.' };
  const files = fd.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return { error: 'Choose at least one statement PDF.' };
  if (files.length > MAX_FILES_PER_RUN) return { error: `Choose up to ${MAX_FILES_PER_RUN} PDFs at a time.` };
  if (files.some((f) => f.size > MAX_UPLOAD_BYTES)) return { error: 'One of those files is too big (the limit is 15 MB each).' };
  const c = getClaudeClient();
  if ('error' in c) return { error: c.error };
  try {
    const input = await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
    const results = await runImport(getDb(), me.id, input, { client: c.client });
    refresh();
    return { results };
  } catch (e) {
    console.error('Statement import failed', e);
    return { error: 'Something went wrong while reading the statements. Nothing was saved.' };
  }
}

/** Reads bank CSV files for one account into the review step. Reading is free; Gemini (free tier) can tidy names and suggest categories when asked. */
export async function importCsvAction(_prev: ImportRunState, fd: FormData): Promise<ImportRunState> {
  const me = await requireProfile();
  if (isDemo()) return { error: 'Uploading files is turned off in the public demo.' };
  const files = fd.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return { error: 'Choose at least one CSV file.' };
  if (files.length > MAX_FILES_PER_RUN) return { error: `Choose up to ${MAX_FILES_PER_RUN} files at a time.` };
  if (files.some((f) => f.size > MAX_UPLOAD_BYTES)) return { error: 'One of those files is too big (the limit is 15 MB each).' };
  const accountId = Number(fd.get('accountId'));
  if (!Number.isInteger(accountId) || accountId <= 0) return { error: 'Choose which account these transactions are from.' };
  const sign = String(fd.get('chargeSign') ?? 'auto');
  const chargeSign: ChargeSign = sign === 'positive' || sign === 'negative' ? sign : 'auto';
  const field = (k: string) => String(fd.get(k) ?? '').trim();
  const mapping: CsvMapping | null = field('map_date') && field('map_description') && (field('map_amount') || (field('map_debit') && field('map_credit')))
    ? { date: field('map_date'), description: field('map_description'), ...(field('map_amount') ? { amount: field('map_amount') } : { debit: field('map_debit'), credit: field('map_credit') }), ...(field('map_card') ? { card: field('map_card') } : {}) }
    : null;
  try {
    const input = await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() })));
    let ai = null;
    let aiUnavailable: string | null = null;
    if (fd.get('useAi') === 'on') {
      const g = getGeminiClient();
      if ('client' in g) ai = g.client;
      else aiUnavailable = 'Gemini isn’t set up yet (it needs GEMINI_API_KEY), so names were tidied the basic way and no categories were suggested.';
    }
    const results = await runCsvImport(getDb(), me.id, accountId, input, { chargeSign, mapping, ai, aiUnavailable });
    refresh();
    return { results };
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    console.error('CSV import failed', e);
    return { error: 'Something went wrong while reading the file. Nothing was saved.' };
  }
}

export async function addStatementAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  let r: { added: number; skippedDuplicates: number };
  try {
    const ids = String(fd.get('rowIds') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
    const edits: RowEdit[] = ids.map((id) => {
      const g = String(fd.get(`g${id}`) ?? '');
      const w = String(fd.get(`w${id}`) ?? '');
      return { id, include: fd.get(`inc${id}`) === 'on', grp: isGroup(g) ? g : null, sub: String(fd.get(`s${id}`) ?? ''), splitWithId: /^\d+$/.test(w) ? Number(w) : null };
    });
    r = await addStatementToLedger(getDb(), me.id, Number(fd.get('statementId')), edits);
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    console.error(e);
    return { error: 'Something went wrong. Nothing was added.' };
  }
  refresh();
  // The review section disappears once added, so confirm on the page you land on.
  redirect(`/import?added=${r.added}&skipped=${r.skippedDuplicates}`);
}

export async function discardStatementAction(fd: FormData): Promise<void> {
  const me = await requireProfile();
  try { await discardStatement(getDb(), me.id, Number(fd.get('statementId'))); } catch (e) { if (!(e instanceof AppError)) throw e; }
  refresh();
}
