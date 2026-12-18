// Records a short GIF of the public demo (made-up data) for the README: docs/img/demo.gif
//   npm run build && npm run record
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import gifenc from 'gifenc';
import pngjs from 'pngjs';

const { GIFEncoder, applyPalette, quantize } = gifenc;
const { PNG } = pngjs;
import puppeteer from 'puppeteer-core';

const chrome = process.env.CHROME_PATH ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (!chrome) { console.error('Chrome not found. Set CHROME_PATH.'); process.exit(1); }
if (!existsSync(resolve('.next', 'BUILD_ID'))) { console.error('Build first:  npm run build'); process.exit(1); }

const port = 3995;
const base = `http://127.0.0.1:${port}`;
const server = spawn('npx', ['next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], { env: { ...process.env, BUDGIE_DEMO: '1', TURSO_DATABASE_URL: '', TURSO_AUTH_TOKEN: '' }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 60; i++) { try { if ((await fetch(`${base}/login`)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 500)); }

const W = 960, H = 600;
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
const gif = GIFEncoder();
const frame = async (delay) => {
  const png = PNG.sync.read(await page.screenshot({ type: 'png' }));
  const rgba = new Uint8Array(png.data);
  const palette = quantize(rgba, 256);
  gif.writeFrame(applyPalette(rgba, palette), png.width, png.height, { palette, delay });
};
const go = (path) => page.goto(base + path, { waitUntil: 'networkidle0' });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

await go('/login'); await frame(1400);
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('button.btn-primary')]);
await frame(2800);                                              // overview with the heads-up card
for (const y of [260, 520]) { await page.evaluate((v) => window.scrollTo(0, v), y); await pause(150); await frame(900); }
await go('/transactions'); await frame(1600);
await go('/shared'); await frame(1800);
await go('/ask');
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Preview what would be sent/.test(b.textContent))?.click());
await pause(1200); await frame(1200);
await page.evaluate(() => document.querySelector('pre')?.scrollIntoView({ block: 'center' })); await pause(200); await frame(3200); // the exact message the AI would get
await page.setViewport({ width: 390, height: 700, deviceScaleFactor: 1, isMobile: true });
await go('/overview'); await frame(2200);                       // and the same app on a phone

gif.finish();
mkdirSync(resolve('docs', 'img'), { recursive: true });
writeFileSync(resolve('docs', 'img', 'demo.gif'), gif.bytes());
await browser.close();
server.kill();
console.log(`Saved docs/img/demo.gif (${Math.round(gif.bytes().length / 1024)} KB)`);
