// Saves a full copy of your Turso database into a local file (everything, both profiles). Keep it somewhere private, for example iCloud Drive.
//   npm run backup:turso                      (saves into data/backups)
//   npm run backup:turso -- "/path/to/folder" (saves into that folder)
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { openDb } from '../src/lib/db/client';
import { copyAll } from '../src/lib/db/copy';

const url = process.env.TURSO_DATABASE_URL;
const token = process.env.TURSO_AUTH_TOKEN;
if (!url || !token) { console.error('TURSO_DATABASE_URL and TURSO_AUTH_TOKEN must be set (in .env.local).'); process.exit(1); }
const dir = resolve(process.argv[2] ?? join(process.cwd(), 'data', 'backups'));
mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const file = join(dir, `turso-${stamp}.db`);
try {
  const total = await copyAll(openDb(url, token), openDb(file));
  console.log(`Saved ${total} rows to ${file}`);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
