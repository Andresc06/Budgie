// Takes a preview image of each design direction in design/ (they load fonts from Google Fonts, so this needs internet).
//   node scripts/design-previews.mjs
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const chrome = process.env.CHROME_PATH ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (!chrome) { console.error('Chrome not found. Set CHROME_PATH.'); process.exit(1); }
const names = ['arcade', 'inventory', 'terminal', 'receipt', 'desktop', 'comic'];
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1180, height: 820, deviceScaleFactor: 1 });
for (const n of names) {
  await page.goto('file://' + resolve('design', `${n}.html`), { waitUntil: 'networkidle0' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: resolve('design', 'previews', `${n}.png`) });
  console.log('saved', n);
}
await browser.close();
