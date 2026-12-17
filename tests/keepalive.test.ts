import { describe, it, expect, beforeAll, afterEach } from 'vitest';

let GET: (req: Request) => Promise<Response>;
let getDb: typeof import('@/lib/db/client').getDb;

beforeAll(async () => {
  process.env.BUDGET_DB = ':memory:';
  ({ getDb } = await import('@/lib/db/client'));
  ({ GET } = await import('@/app/api/keepalive/route'));
});
afterEach(() => { delete process.env.CRON_SECRET; });

const call = (auth?: string) => GET(new Request('http://x/api/keepalive', { headers: auth ? { authorization: auth } : {} }));

describe('the daily keep-alive call', () => {
  it('refuses when no secret is configured, so it can never be open to everyone', async () => {
    expect((await call()).status).toBe(503);
  });
  it('refuses a missing or wrong secret', async () => {
    process.env.CRON_SECRET = 'right-secret-value';
    expect((await call()).status).toBe(401);
    expect((await call('Bearer wrong-secret-valu')).status).toBe(401);
    expect((await call('right-secret-value')).status).toBe(401);
  });
  it('with the right secret it records the time in the database and says nothing about your data', async () => {
    process.env.CRON_SECRET = 'right-secret-value';
    const res = await call('Bearer right-secret-value');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(['at', 'ok']);
    const row = (await getDb().prepare('SELECT pinged_at FROM keepalive WHERE id = 1').get()) as { pinged_at: string };
    expect(row.pinged_at).toBe(body.at);
    await call('Bearer right-secret-value'); // a second call updates the same single row
    expect(await getDb().prepare('SELECT COUNT(*) AS n FROM keepalive').get()).toEqual({ n: 1 });
  });
});
