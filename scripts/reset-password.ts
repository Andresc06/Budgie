// Sets a new password for a profile. Run it on the computer that hosts the app (nobody else can do this from the website).
//   npm run reset-password -- "Andres"
import { createInterface } from 'node:readline';
import { getDb } from '../src/lib/db/client';
import { changePassword, listProfiles } from '../src/lib/db/repo/profiles';
import { deleteProfileSessions } from '../src/lib/auth/session';

const name = process.argv[2];
const db = getDb();
const profiles = await listProfiles(db);
const profile = profiles.find((p) => p.name.toLowerCase() === (name ?? '').toLowerCase());
if (!profile) {
  console.error(`Usage: npm run reset-password -- "Profile name"\nProfiles: ${profiles.map((p) => p.name).join(', ') || '(none yet)'}`);
  process.exit(1);
}

function ask(prompt: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const w = rl as unknown as { _writeToOutput: (s: string) => void };
    process.stdout.write(prompt);
    w._writeToOutput = () => {}; // hide what is typed
    rl.question('', (answer) => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

const one = await ask(`New password for ${profile.name}: `);
const two = await ask('Type it again: ');
if (one !== two) { console.error('The two passwords are not the same. Nothing was changed.'); process.exit(1); }
await changePassword(db, profile.id, one);
await deleteProfileSessions(db, profile.id); // log them out everywhere
console.log(`Done. ${profile.name} can log in with the new password (all devices were logged out).`);
