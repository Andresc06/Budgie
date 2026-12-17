// Builds the v2 mockup (profiles, splits, Shared page, in-app colors) as ONE file:
// web/mockups/v2/index.html. All 5 palettes are inside; each profile picks one in Settings › Appearance.
// Usage: node web/mockups/themes/src/build-v2.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FONTS, STYLE, tokens, palettes } from './palettes.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', '..', 'v2');
mkdirSync(outDir, { recursive: true });
const template = readFileSync(join(here, 'app-template.html'), 'utf8');

const css = [`:root{${STYLE}}`].concat(palettes.map((p) => {
  const sel = `:root[data-palette=${p.id}]`;
  const dark = tokens(p.dark) + 'color-scheme:dark';
  return `${sel}{${tokens(p.light)}color-scheme:light}
@media (prefers-color-scheme:dark){${sel}:not([data-mode=light]){${dark}}}
${sel}[data-mode=dark]{${dark}}
${(p.extra || '').split('.theme-' + p.id).join(sel)}`;
})).join('\n');

const list = palettes.map((p) => ({
  id: p.id, label: p.label,
  sw: [p.light.bg, p.light['nav-bg'] || p.light.surface, p.light.accent, p.light['accent-soft'], p.dark.surface, p.dark.accent]
}));

const html = template
  .replace('__FONTS__', () => FONTS)
  .replace('__PALETTE_CSS__', () => css)
  .replace('__PALETTES__', () => JSON.stringify(list));
writeFileSync(join(outDir, 'index.html'), html);
console.log('wrote v2/index.html');
