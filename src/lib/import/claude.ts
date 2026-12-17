import Anthropic from '@anthropic-ai/sdk';
import type { CategoryMap } from '@/lib/db/repo/setup';
import { buildSchema } from './schema';
import { buildPrompt } from './prompt';
import type { Extraction, FeeTarget, Rule } from './types';

export const MODEL = 'claude-opus-5-5';
export const EFFORT = 'medium'; // low | medium | high. Lower is faster and cheaper.
export const MAX_TOKENS = 16000;
export const API_VERSION = '2026-10-21';
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const PRICE_PER_MTOK = { input: 4, output: 20 }; // USD, only used for the estimate shown to you

export interface Usage { inputTokens: number; outputTokens: number }

export const estimateCostUsd = (u: Usage): number => (u.inputTokens * PRICE_PER_MTOK.input + u.outputTokens * PRICE_PER_MTOK.output) / 1_000_000;

/** The request body for one statement. Thinking is always on for this model, so it is not sent. */
export function buildRequest(pdfBase64: string, categories: CategoryMap, rules: Rule[], fee: FeeTarget): Record<string, unknown> {
  return {
    model: MODEL,
    max_tokens: MAX_TOKENS,
    fallbacks: 'default', // if the model declines, the API reruns the request on a fallback model
    output_config: { effort: EFFORT, format: { type: 'json_schema', schema: buildSchema(categories) } },
    messages: [{
      role: 'user',
      content: [
        { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 } },
        { type: 'text', text: buildPrompt(categories, rules, fee) },
      ],
    }],
  };
}

export interface ClaudeMessage {
  stop_reason: string | null;
  content: { type: string; text?: string }[];
  usage?: { input_tokens?: number; output_tokens?: number };
}

export type ParseResult = { ok: true; data: Extraction; usage: Usage } | { ok: false; error: string };

export function parseMessage(msg: ClaudeMessage): ParseResult {
  if (msg.stop_reason === 'refusal') return { ok: false, error: 'Claude declined to process this document (safety refusal).' };
  if (msg.stop_reason === 'max_tokens') return { ok: false, error: 'This statement is too long for a single response (it hit the output limit).' };
  const text = (msg.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
  if (!text) return { ok: false, error: 'Claude returned no content.' };
  let data: Extraction;
  try {
    data = JSON.parse(text) as Extraction;
  } catch {
    return { ok: false, error: 'Claude’s answer was not valid JSON.' };
  }
  if (!data || typeof data.bank !== 'string' || !Array.isArray(data.transactions)) return { ok: false, error: 'Claude’s answer had no transactions list.' };
  return { ok: true, data, usage: { inputTokens: msg.usage?.input_tokens ?? 0, outputTokens: msg.usage?.output_tokens ?? 0 } };
}

/** Turns an API failure into a message a person can act on. */
export function explainApiError(status: number, message: string): { message: string; retryable: boolean } {
  if (/credit balance|insufficient (funds|credit)|billing/i.test(message)) {
    return { message: 'Your Anthropic account has no credit left. Add credit at console.anthropic.com › Plans & Billing, then try again.', retryable: false };
  }
  if (status === 401) return { message: 'Anthropic rejected the API key. Check ANTHROPIC_API_KEY in your settings (.env.local).', retryable: false };
  if (status === 403) return { message: 'Your Anthropic API key is not allowed to use this model. Check your organization’s access at console.anthropic.com.', retryable: false };
  if (status === 429) return { message: 'Anthropic is rate-limiting requests. Wait a minute and try again.', retryable: true };
  if (status >= 500 || status === 529) return { message: 'Claude is busy right now. Try again in a moment.', retryable: true };
  return { message: `Claude could not process this file: ${message}`, retryable: false };
}

export class ClaudeApiError extends Error {
  constructor(message: string, public retryable: boolean) {
    super(message);
    this.name = 'ClaudeApiError';
  }
}

/** The one thing the importer needs from Claude, so tests can swap in a fake. */
export interface ClaudeClient {
  send(body: Record<string, unknown>): Promise<ClaudeMessage>;
}

export function createAnthropicClient(apiKey: string): ClaudeClient {
  const sdk = new Anthropic({
    apiKey,
    maxRetries: 0, // we retry once ourselves, with a pause
    timeout: 5 * 60 * 1000,
    defaultHeaders: { 'anthropic-version': API_VERSION, 'anthropic-beta': FALLBACK_BETA },
  });
  return {
    async send(body) {
      try {
        // Streaming avoids request time-outs on long statements; we only need the finished message.
        const message = await sdk.messages.stream(body as unknown as Anthropic.MessageCreateParamsNonStreaming).finalMessage();
        return message as unknown as ClaudeMessage;
      } catch (e) {
        if (e instanceof Anthropic.APIError) {
          const inner = (e.error as { error?: { message?: string } } | undefined)?.error?.message;
          const x = explainApiError(e.status ?? 0, inner ?? e.message);
          throw new ClaudeApiError(x.message, x.retryable);
        }
        throw new ClaudeApiError(`Network problem: ${e instanceof Error ? e.message : String(e)}`, true);
      }
    },
  };
}

/** Asks Claude to read one statement. Tries once more (after a pause) if the problem looks temporary. */
export async function extractStatement(
  client: ClaudeClient,
  pdfBase64: string,
  categories: CategoryMap,
  rules: Rule[],
  fee: FeeTarget,
  opts: { retries?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<ParseResult> {
  const retries = opts.retries ?? 1;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const body = buildRequest(pdfBase64, categories, rules, fee);
  for (let attempt = 0; ; attempt++) {
    try {
      return parseMessage(await client.send(body));
    } catch (e) {
      const retryable = e instanceof ClaudeApiError ? e.retryable : true;
      if (retryable && attempt < retries) { await sleep(5000); continue; }
      return { ok: false, error: e instanceof Error ? e.message : 'Claude could not be reached.' };
    }
  }
}
