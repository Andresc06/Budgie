'use server';

import { revalidatePath } from 'next/cache';
import { getDb } from '@/lib/db/client';
import { requireProfile } from '@/lib/auth/guard';
import { monthKey, todayIso } from '@/lib/dates';
import { buildFacts } from '@/lib/ai/facts';
import { askGemini, buildQuestionPrompt, buildSummaryPrompt, getGeminiClient } from '@/lib/ai/gemini';
import { answerLimiter } from '@/lib/ai/limiter';
import { saveSummary, setShareMerchants } from '@/lib/db/repo/summaries';

export type Answer = { ok: true; text: string } | { ok: false; error: string };

/** Sends your question and your own totals (never transactions) to Gemini. */
export async function askQuestionAction(question: string): Promise<Answer> {
  const me = await requireProfile();
  const q = String(question ?? '').trim();
  if (!q) return { ok: false, error: 'Type a question first.' };
  if (q.length > 500) return { ok: false, error: 'Please keep the question under 500 characters.' };
  if (!answerLimiter.take(`ask:${me.id}`)) return { ok: false, error: 'That’s a lot of questions for one hour. Try again a little later.' };
  const c = getGeminiClient();
  if ('error' in c) return { ok: false, error: c.error };
  const facts = await buildFacts(getDb(), me.id, todayIso(), { shareMerchants: me.aiShareMerchants });
  return await askGemini(c.client, buildQuestionPrompt(facts, q));
}

/** Shows the exact text that would be sent to Gemini for a question. Nothing is sent. */
export async function previewPayloadAction(question: string): Promise<string> {
  const me = await requireProfile();
  const facts = await buildFacts(getDb(), me.id, todayIso(), { shareMerchants: me.aiShareMerchants });
  return buildQuestionPrompt(facts, String(question ?? '').trim().slice(0, 500) || 'Where did my money go last month?');
}

export interface SummaryState { error?: string; ok?: boolean }

/** Writes (or refreshes) the saved summary of the current month. */
export async function writeSummaryAction(_p: SummaryState): Promise<SummaryState> {
  const me = await requireProfile();
  if (!answerLimiter.take(`ask:${me.id}`)) return { error: 'That’s a lot of requests for one hour. Try again a little later.' };
  const c = getGeminiClient();
  if ('error' in c) return { error: c.error };
  const today = todayIso();
  const month = monthKey(today);
  const facts = await buildFacts(getDb(), me.id, today, { shareMerchants: me.aiShareMerchants });
  const r = await askGemini(c.client, buildSummaryPrompt(facts, month));
  if (!r.ok) return { error: r.error };
  await saveSummary(getDb(), me.id, month, r.text);
  revalidatePath('/ask');
  return { ok: true };
}

export async function setMerchantsAction(fd: FormData): Promise<void> {
  const me = await requireProfile();
  await setShareMerchants(getDb(), me.id, fd.get('on') === '1');
  revalidatePath('/ask');
}
