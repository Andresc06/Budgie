// Builds color variants of the ORIGINAL mockup design (Inter + Space Grotesk, 16px cards, white menu).
// Only colors change between files. Output: web/mockups/colors/
// Usage: node web/mockups/themes/src/build-colors.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', '..', 'colors');
mkdirSync(outDir, { recursive: true });
const template = readFileSync(join(here, 'template.html'), 'utf8');

import { FONTS, STYLE, tokens, palettes } from './palettes.mjs';

const switcher = JSON.stringify(palettes.map(({ id, file, label }) => ({ id, file, label })));

for (const p of palettes) {
  const dark = tokens(p.dark) + 'color-scheme:dark';
  const css = `:root{${STYLE}${tokens(p.light)}color-scheme:light}
@media (prefers-color-scheme:dark){:root:not([data-mode=light]){${dark}}}
:root[data-mode=dark]{${dark}}
${p.extra || ''}`;
  const html = template
    .replaceAll('__THEME_LABEL__', () => p.label)
    .replaceAll('__THEME_ID__', () => p.id)
    .replace('__FONTS__', () => FONTS)
    .replace('__THEME_CSS__', () => css)
    .replace('__THEMES__', () => switcher)
    .replace('__SHOW_MODES__', () => 'true');
  writeFileSync(join(outDir, p.file), html);
  console.log('wrote colors/' + p.file);
}

const sw = (c) => [c.bg, c.surface, c['nav-bg'] || c.surface, c.accent, c['accent-soft'], c['warn-bar']];
const index = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Budget color options</title>
<style>
:root{--bg:#F4F5F7;--card:#FFFFFF;--ink:#16191D;--muted:#596270;--line:#E1E4E8}
@media (prefers-color-scheme:dark){:root{--bg:#121417;--card:#1B1E22;--ink:#ECEEF1;--muted:#A2AAB5;--line:#2A2F36}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 Inter,system-ui,-apple-system,sans-serif}
main{max-width:1040px;margin:0 auto;padding:40px 16px 64px}
h1{margin:0;font-size:28px}
p{color:var(--muted);margin:6px 0 0}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:16px;margin-top:28px}
a.card{display:flex;flex-direction:column;gap:10px;padding:20px;border-radius:16px;background:var(--card);border:1px solid var(--line);color:inherit;text-decoration:none}
a.card:hover{border-color:var(--ink)}
a.card:focus-visible{outline:3px solid var(--ink);outline-offset:2px}
.sw{display:flex;gap:6px}
.sw i{width:30px;height:30px;border-radius:8px;border:1px solid rgba(127,127,127,.35)}
.mode{font-size:12px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.05em}
h2{margin:0;font-size:19px}
</style>
</head>
<body>
<main>
  <h1>Color options for the first design</h1>
  <p>Same layout, fonts and shapes as the first mockup. Only the colors change. Each page has a switcher in the bottom-right corner for colors and for Light / Dark.</p>
  <div class="grid">
    ${palettes.map((p, i) => `<a class="card" href="${p.file}">
      <span class="mode">Light</span><div class="sw" aria-hidden="true">${sw(p.light).map((c) => `<i style="background:${c}"></i>`).join('')}</div>
      <span class="mode">Dark</span><div class="sw" aria-hidden="true">${sw({ ...p.light, ...p.dark, 'nav-bg': p.dark['nav-bg'] || p.dark.surface }).map((c) => `<i style="background:${c}"></i>`).join('')}</div>
      <h2>${i + 1}. ${p.label}</h2>
      <p>${p.note}</p>
    </a>`).join('\n    ')}
  </div>
</main>
</body>
</html>
`;
writeFileSync(join(outDir, 'index.html'), index);
console.log('wrote colors/index.html');
