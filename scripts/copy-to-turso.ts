// Copies everything from a local Budget database file into your Turso database (run once, when you move to hosting).
//   npm run copy:to-turso -- "/path/to/budget.db"
// Needs TURSO_DATABASE_URL and TURSO_AUTH_TOKEN (read from .env.local). The Turso database must be empty.
import { openDb } from '../src/lib/db/client';
import { copyAll } from '../src/lib/db/copy';

const source = process.argv[2];
const url = process.env.TURSO_DATABASE_URL;
const token = process.env.TURSO_AUTH_TOKEN;
if (!source || !url || !token) {
  console.error('Usage: npm run copy:to-turso -- "/path/to/budget.db"\nTURSO_DATABASE_URL and TURSO_AUTH_TOKEN must be set (in .env.local).');
  process.exit(1);
}
try {
  const total = await copyAll(openDb(source), openDb(url, token), console.log);
  console.log(`Done. Copied ${total} rows and checked every table.`);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
