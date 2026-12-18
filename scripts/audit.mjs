// Accessibility and performance check of the public demo (made-up data).
//   npm run build && npm run audit             axe: every page, light and dark, laptop and phone
//   npm run build && npm run audit -- --lighthouse    also Lighthouse (downloads it with npx the first time)
// Exits with an error if any accessibility rule fails, so it can also run in CI.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const chrome = process.env.CHROME_PATH ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (!chrome) { console.error('Chrome not found. Set CHROME_PATH.'); process.exit(1); }
if (!existsSync(resolve('.next', 'BUILD_ID'))) { console.error('Build first:  npm run build'); process.exit(1); }

const port = 3996;
const base = `http://127.0.0.1:${port}`;
const server = spawn('npx', ['next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], { env: { ...process.env, BUDGIE_DEMO: '1', TURSO_DATABASE_URL: '', TURSO_AUTH_TOKEN: '' }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 60; i++) { try { if ((await fetch(`${base}/login`)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 500)); }

const axeSource = readFileSync(resolve('node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];
const LOGGED_OUT = ['/login', '/login?p=1'];
const LOGGED_IN = ['/overview', '/transactions', '/transactions/new', '/import', '/shared', '/savings', '/bills', '/ask', '/settings', '/settings?tab=accounts', '/settings?tab=rules', '/settings?tab=budget', '/settings?tab=appearance', '/settings?tab=profiles', '/add-profile'];

const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
let failures = 0, checks = 0;
for (const scheme of ['light', 'dark']) {
  for (const [name, width, height] of [['laptop', 1280, 800], ['phone', 390, 844]]) {
    for (const loggedIn of [false, true]) {
      const page = await browser.newPage();
      if (loggedIn) await page.setCookie({ name: 'budgie_demo', value: '1', url: base }); // the demo's login is just this cookie
      await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
      await page.setViewport({ width, height, isMobile: name === 'phone' });
      for (const path of loggedIn ? LOGGED_IN : LOGGED_OUT) {
        await page.goto(base + path, { waitUntil: 'networkidle0' });
        await page.evaluate(axeSource);
        const found = await page.evaluate(async (rules) => (await axe.run(document, { runOnly: rules })).violations.map((v) => `${v.id} (${v.nodes.length}): ${v.help}`), RULES);
        checks++;
        for (const f of found) { failures++; console.log(`FAIL ${scheme} ${name} ${path}: ${f}`); }
      }
      await page.close();
    }
  }
}
await browser.close();
console.log(`axe: ${checks} page checks, ${failures} problems`);

if (process.argv.includes('--lighthouse')) {
  const dir = mkdtempSync(join(tmpdir(), 'budgie-lh-'));
  console.log('\nLighthouse (performance / accessibility / best practices; SEO is left out on purpose: the app asks search engines not to index it)');
  for (const path of ['/login', '/overview', '/transactions', '/bills']) {
    for (const preset of ['desktop', 'mobile']) {
      const out = join(dir, `${path.slice(1)}-${preset}.json`);
      const args = ['--yes', 'lighthouse', base + path, '--only-categories=performance,accessibility,best-practices', '--output=json', `--output-path=${out}`, '--quiet',
        `--chrome-path=${chrome}`, '--chrome-flags=--headless=new --no-sandbox', '--extra-headers={"Cookie":"budgie_demo=1"}', ...(preset === 'desktop' ? ['--preset=desktop'] : [])];
      spawnSync('npx', args, { stdio: 'ignore' });
      if (!existsSync(out)) { console.log(`${path} ${preset}: Lighthouse did not finish`); continue; }
      const r = JSON.parse(readFileSync(out, 'utf8'));
      const s = (k) => Math.round((r.categories[k].score ?? 0) * 100);
      console.log(`${path.padEnd(14)} ${preset.padEnd(8)} performance ${s('performance')}  accessibility ${s('accessibility')}  best practices ${s('best-practices')}  LCP ${r.audits['largest-contentful-paint'].displayValue}  CLS ${r.audits['cumulative-layout-shift'].displayValue}`);
    }
  }
}
server.kill();
process.exit(failures ? 1 : 0);
