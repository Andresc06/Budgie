/** At most `max` AI requests per person per hour, so the free tier isn't used up by accident. Kept in memory, so the count restarts with the server and is per server copy. */
export class AnswerLimiter {
  private hits = new Map<string, number[]>();
  constructor(private max = 30) {}
  take(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < 3600_000);
    if (recent.length >= this.max) { this.hits.set(key, recent); return false; }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }
}
const g = globalThis as unknown as { __aiLimiter?: AnswerLimiter };
export const answerLimiter = (g.__aiLimiter ??= new AnswerLimiter(30));
