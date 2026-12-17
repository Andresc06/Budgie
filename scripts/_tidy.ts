import { readFileSync, readdirSync } from 'node:fs';
import { readCsv } from '../src/lib/import/csv';
import { tidyMerchant } from '../src/lib/import/ai-clean';
const dir = '/Users/gigi/Downloads/StatementsExamples';
for (const f of readdirSync(dir).filter((x) => x.endsWith('.csv'))) {
  const r = readCsv(readFileSync(`${dir}/${f}`, 'utf8'), {});
  console.log(`== ${f}: ${r.rows.length} rows`);
  for (const row of r.rows.slice(0, 12)) console.log(`  ${row.description.padEnd(44)} -> ${tidyMerchant(row.description)}`);
}
