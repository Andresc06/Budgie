import type { Db } from '@/lib/db/client';
import { listCategories } from '@/lib/db/repo/setup';
import { listAccounts } from '@/lib/db/repo/accounts';
import { listRules } from '@/lib/db/repo/rules';
import { knownFingerprints, ledgerDateAmounts, saveStatement } from '@/lib/db/repo/statements';
import { estimateCostUsd, extractStatement, type ClaudeClient } from './claude';
import { processStatement } from './process';
import { DEFAULT_FEE_TARGET, type Extraction } from './types';

export const MAX_PDF_BYTES = 20 * 1024 * 1024;

export type FileResult =
  | { ok: true; fileName: string; statementId: number | null; rows: number; duplicates: number; payments: number; warnings: string[]; costUsd: number }
  | { ok: false; fileName: string; error: string };

const isPdf = (b: Uint8Array) => b.length > 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d; // "%PDF-"

/**
 * Reads statement PDFs with Claude and saves each one for review.
 * Claude is asked about all files at the same time; the results are then saved one by one, in order,
 * so a file that repeats an earlier one in the same batch is recognized as already imported.
 */
export async function runImport(
  db: Db,
  profileId: number,
  files: { name: string; bytes: Uint8Array }[],
  deps: { client: ClaudeClient; sleep?: (ms: number) => Promise<void> },
): Promise<FileResult[]> {
  const categories = await listCategories(db, profileId);
  const rules = await listRules(db, profileId);
  const fee = categories[DEFAULT_FEE_TARGET.grp].includes(DEFAULT_FEE_TARGET.sub) ? { ...DEFAULT_FEE_TARGET } : null;

  type Read = { ok: true; data: Extraction; usage: { inputTokens: number; outputTokens: number } } | { ok: false; error: string };
  const reads: Read[] = await Promise.all(
    files.map(async (f): Promise<Read> => {
      if (!isPdf(f.bytes)) return { ok: false, error: `“${f.name}” is not a PDF file.` };
      if (f.bytes.length > MAX_PDF_BYTES) return { ok: false, error: `“${f.name}” is too big (the limit is 20 MB).` };
      const r = await extractStatement(deps.client, Buffer.from(f.bytes).toString('base64'), categories, rules, fee, { sleep: deps.sleep });
      return r.ok ? { ok: true, data: r.data, usage: r.usage } : { ok: false, error: r.error };
    }),
  );

  const results: FileResult[] = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const read = reads[i];
    if (!read.ok) { results.push({ ok: false, fileName: f.name, error: read.error }); continue; }

    const dates = read.data.transactions.map((t) => t.date).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    const processed = processStatement(read.data, {
      categories,
      rules,
      accounts: await listAccounts(db, profileId),
      knownFingerprints: await knownFingerprints(db, profileId),
      ledgerDateAmounts: dates.length ? await ledgerDateAmounts(db, profileId, dates[0], dates[dates.length - 1]) : new Map(),
    });
    const costUsd = estimateCostUsd(read.usage);
    // Nothing new in this file: it was imported before, so there is nothing to review.
    const statementId = processed.rows.length === 0 && processed.duplicates > 0
      ? null
      : await saveStatement(db, profileId, { fileName: f.name, extraction: read.data, result: processed, usage: read.usage });
    results.push({ ok: true, fileName: f.name, statementId, rows: processed.rows.length, duplicates: processed.duplicates, payments: processed.payments, warnings: processed.warnings, costUsd });
  }
  return results;
}
