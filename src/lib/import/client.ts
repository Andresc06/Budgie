import { readFileSync } from 'node:fs';
import { isDemo } from '@/lib/demo-mode';
import { createAnthropicClient, type ClaudeClient, type ClaudeMessage } from './claude';

/**
 * The Claude connection used by the Import page.
 * Developer-only switch: BUDGET_FAKE_CLAUDE_FILE=/path/answer.json answers every PDF with that JSON and
 * spends nothing, which is how the website is tested without credit.
 */
export function getClaudeClient(): { client: ClaudeClient } | { error: string } {
  if (isDemo()) return { error: 'Statement reading is turned off in the public demo.' };
  const fake = process.env.BUDGET_FAKE_CLAUDE_FILE;
  if (fake) {
    const text = readFileSync(fake, 'utf8');
    const message: ClaudeMessage = { stop_reason: 'end_turn', content: [{ type: 'text', text }], usage: { input_tokens: 25000, output_tokens: 4000 } };
    return { client: { async send() { return message; } } };
  }
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return { error: 'Add your Anthropic API key first: put ANTHROPIC_API_KEY=sk-ant-… in your settings (.env.local), then restart the app.' };
  return { client: createAnthropicClient(key) };
}
