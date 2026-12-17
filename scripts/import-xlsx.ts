// Imports a Budget .xlsx into an existing profile without opening the website.
//   npm run import:xlsx -- "/path/to/Budget 2026.xlsx" "Andres"
import { getDb } from '../src/lib/db/client';
import { listProfiles } from '../src/lib/db/repo/profiles';
import { readWorkbook } from '../src/lib/xlsx/parse';
import { importBudget } from '../src/lib/xlsx/import';

const [file, name] = process.argv.slice(2);
if (!file || !name) {
  console.error('Usage: npm run import:xlsx -- "/path/to/Budget 2026.xlsx" "Profile name"');
  process.exit(1);
}
const db = getDb();
const profiles = await listProfiles(db);
const profile = profiles.find((p) => p.name.toLowerCase() === name.toLowerCase());
if (!profile) {
  console.error(`No profile named "${name}". Profiles: ${profiles.map((p) => p.name).join(', ') || '(none yet, open the website first)'}`);
  process.exit(1);
}
const report = await importBudget(db, profile.id, await readWorkbook(file));
console.log(`Imported into ${profile.name}:`);
console.log(JSON.stringify({ ...report, notes: undefined }, null, 2));
for (const n of report.notes) console.log(' -', n);
