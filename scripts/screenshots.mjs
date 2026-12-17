// Takes the README screenshots from the public demo (made-up data), at laptop, iPad and phone sizes.
//   npm run build && npm run screenshots
// Needs Google Chrome. If it is not in the usual place: CHROME_PATH="/path/to/chrome" npm run screenshots
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const chrome = process.env.CHROME_PATH ?? [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find(existsSync);
if (!chrome) { console.error('Chrome not found. Set CHROME_PATH to its location.'); process.exit(1); }
if (!existsSync(resolve('.next', 'BUILD_ID'))) { console.error('Build first:  npm run build'); process.exit(1); }

const port = 3997;
const base = `http://127.0.0.1:${port}`;
const out = resolve('docs', 'img');
mkdirSync(out, { recursive: true });

// the demo never reads your real database or keys, whatever is in .env.local
const server = spawn('npx', ['next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
  env: { ...process.env, BUDGIE_DEMO: '1', TURSO_DATABASE_URL: '', TURSO_AUTH_TOKEN: '' }, stdio: 'ignore',
});
const stop = () => server.kill();
process.on('exit', stop);

for (let i = 0; i < 60; i++) { try { if ((await fetch(`${base}/login`)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 500)); }

const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage();
const view = (width, height, mobile) => page.setViewport({ width, height, deviceScaleFactor: mobile ? 2 : 1.5, isMobile: mobile, hasTouch: mobile });
const go = (path) => page.goto(base + path, { waitUntil: 'networkidle0' });
const shot = (name) => page.screenshot({ path: resolve(out, `${name}.png`) });

await view(1360, 900, false);
await go('/login');
await shot('login');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('button.btn-primary')]);
await shot('overview');
for (const name of ['transactions', 'shared', 'savings', 'bills']) { await go(`/${name}`); await shot(name); }
await go('/ask');
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Preview what would be sent/.test(b.textContent))?.click());
await new Promise((r) => setTimeout(r, 1500));
await shot('ask');

await view(820, 1180, true); // iPad, portrait
await go('/overview'); await shot('ipad-overview');
await go('/transactions'); await shot('ipad-transactions');

await view(390, 844, true); // iPhone
await go('/overview'); await shot('phone-overview');
await go('/transactions');
await page.evaluate(() => document.querySelector('.txrow.th')?.scrollIntoView({ block: 'start' }));
await shot('phone-transactions');

await browser.close();
stop();
console.log(`Screenshots saved in ${out}`);
