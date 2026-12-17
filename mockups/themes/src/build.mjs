// Builds one standalone HTML mockup per theme from template.html, plus an index page.
// Usage: node web/mockups/themes/src/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..');
const template = readFileSync(join(here, 'template.html'), 'utf8');

const themes = [
  {
    id: 'receipt', file: 'theme-1-receipt.html', label: 'Receipt',
    blurb: 'A printed receipt from a register: torn zig-zag edges, a wide store-name headline, typewriter amounts with dotted leaders, and a blue PAID stamp on settled bills.',
    swatches: ['#D9DEE4', '#FFFFFF', '#1E2024', '#2E3BC9', '#C8321E'],
    fonts: 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..800&family=DM+Mono:wght@400;500&display=swap',
    css: `
:root{--bg:#D9DEE4;--surface:#FFFFFF;--surface-2:#EEF0F3;--inset:#F6F7F9;--ink:#1E2024;--muted:#5B6169;--line:#CDD2D9;--rule:#DCE0E5;--track:#E6E9ED;
--accent:#2E3BC9;--accent-ink:#FFFFFF;--accent-soft:#E7E9FB;--good:#2E3BC9;--link:#2E3BC9;--bar:#1E2024;--tick:#2E3BC9;--warn:#B12A16;--warn-bar:#C8321E;--warn-soft:#FBE7E3;--focus:#2E3BC9;
--nav-bg:#1E2024;--nav-ink:#F2F3F5;--nav-sub:#B3B9C2;--nav-icon:#B3B9C2;--nav-hover:#2B2E34;--nav-active-bg:#FFFFFF;--nav-active-ink:#1E2024;--nav-note-bg:#2B2E34;--nav-border:0;
--radius:3px;--radius-sm:3px;--shadow:none;--card-border:0;--seg-shadow:0 0 0 1px #CDD2D9;--banner-border:1.5px dashed #2E3BC9;
--font-body:"Archivo",system-ui,sans-serif;--font-display:"Archivo",system-ui,sans-serif;--font-num:"DM Mono",ui-monospace,monospace;--font-label:"DM Mono",ui-monospace,monospace;
--display-weight:800;--display-tracking:.01em;--display-case:uppercase;--h1-size:32px;
--big-font:"DM Mono",ui-monospace,monospace;--big-weight:500;--big-size:31px;
--font-h2:"Archivo",system-ui,sans-serif;--h2-size:15px;--h2-weight:800;--h2-tracking:.07em;--h2-case:uppercase;--label-tracking:.08em;
--bar-h:10px;--bar-radius:0}
.theme-receipt h1,.theme-receipt h2,.theme-receipt .goal-name,.theme-receipt .brand-name{font-stretch:125%}
.theme-receipt .big{letter-spacing:-.03em}
/* signature: every card is a torn-off receipt */
.theme-receipt .card{padding-bottom:32px;-webkit-mask:conic-gradient(from -45deg at bottom,#0000,#000 1deg 89deg,#0000 90deg) 50%/16px 100%;mask:conic-gradient(from -45deg at bottom,#0000,#000 1deg 89deg,#0000 90deg) 50%/16px 100%}
.theme-receipt .leader{border-bottom:2px dotted #A7AEB8;margin:0 6px;align-self:flex-end;transform:translateY(-5px);min-width:20px}
.theme-receipt .pill-good{background:transparent;border:2px solid var(--accent);color:var(--accent);border-radius:4px;font-family:var(--font-num);text-transform:uppercase;letter-spacing:.12em;transform:rotate(-3deg)}
.theme-receipt .pill-warn,.theme-receipt .pill-plain{border-radius:4px;font-family:var(--font-num);text-transform:uppercase;letter-spacing:.06em;font-size:12px}
.theme-receipt .chip,.theme-receipt .tag,.theme-receipt .chip-btn{border-radius:3px}
.theme-receipt .seg button{text-transform:uppercase;letter-spacing:.06em;font-size:13px}
.theme-receipt .msg.mine,.theme-receipt .msg.theirs{border-radius:3px}
`
  },
  {
    id: 'banknote', file: 'theme-2-banknote.html', label: 'Banknote',
    blurb: 'Security paper and engraved type: a pale green ground, guilloché patterns and an inner frame on the headline numbers, Bodoni figures, and a red serial number on each month.',
    swatches: ['#E3EBE6', '#F7FAF8', '#17302A', '#2F5D50', '#4E3F86', '#A3271F'],
    fonts: 'https://fonts.googleapis.com/css2?family=Bodoni+Moda:opsz,wght@6..96,500..700&family=Public+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500&display=swap',
    css: `
:root{--bg:#E3EBE6;--surface:#F7FAF8;--surface-2:#E8F0EC;--inset:#FFFFFF;--ink:#17302A;--muted:#4D645E;--line:#C3D3CB;--rule:#D3DFD9;--track:#D6E2DC;
--accent:#2F5D50;--accent-ink:#F7FAF8;--accent-soft:#DAE8E1;--good:#2F5D50;--link:#4E3F86;--bar:#2F5D50;--tick:#4E3F86;--warn:#8E3420;--warn-bar:#B0442C;--warn-soft:#F4E2DA;--focus:#4E3F86;
--nav-bg:#17302A;--nav-ink:#E8F0EC;--nav-sub:#A9C0B7;--nav-icon:#A9C0B7;--nav-hover:#21403A;--nav-active-bg:#E3EBE6;--nav-active-ink:#17302A;--nav-note-bg:#21403A;--nav-border:0;
--radius:10px;--radius-sm:8px;--shadow:none;--card-border:1px solid #C3D3CB;--seg-shadow:0 1px 2px rgba(23,48,42,.14);--banner-border:1px solid #BFD4CA;
--font-body:"Public Sans",system-ui,sans-serif;--font-display:"Bodoni Moda",Didot,serif;--font-num:"Public Sans",system-ui,sans-serif;--font-label:"Public Sans",system-ui,sans-serif;
--display-weight:600;--display-tracking:0;--h1-size:40px;
--big-font:"Bodoni Moda",Didot,serif;--big-weight:600;--big-size:38px;
--font-h2:"Bodoni Moda",Didot,serif;--h2-size:21px;--h2-weight:600;--label-tracking:.12em}
/* signature: headline numbers printed like a note, with guilloché and an engraved inner frame */
.theme-banknote .kpis .kpi{outline:1px solid #9DB8AC;outline-offset:-7px;padding:24px 26px;background-color:var(--surface);
  background-image:repeating-radial-gradient(circle at 100% 0,transparent 0 9px,rgba(47,93,80,.08) 9px 10px),repeating-radial-gradient(circle at 0 100%,transparent 0 9px,rgba(78,63,134,.06) 9px 10px)}
.theme-banknote .serial{display:block;margin-bottom:4px;font-family:"IBM Plex Mono",monospace;font-size:13px;letter-spacing:.2em;color:#A3271F}
.theme-banknote .brand-mark{border-radius:50%;background:repeating-radial-gradient(circle,#2F5D50 0 2px,#3E7566 2px 4px)}
.theme-banknote .th{font-size:11px}
`
  },
  {
    id: 'arcade', file: 'theme-3-arcade.html', label: 'Arcade',
    blurb: 'A game menu for your money: thick outlines, hard shadows that press in when clicked, progress bars split into blocks like an XP meter, and a bright color for each headline number.',
    swatches: ['#E8F4FF', '#FFD23F', '#FF9FCB', '#8EE3BF', '#3A3AF5', '#121212'],
    fonts: 'https://fonts.googleapis.com/css2?family=Bungee&family=Lexend:wght@400;500;600;700&family=Silkscreen&display=swap',
    css: `
:root{--bg:#E8F4FF;--surface:#FFFFFF;--surface-2:#FFF3C4;--inset:#FFFFFF;--ink:#121212;--muted:#4A4A55;--line:#121212;--rule:#E1E4EA;--track:#FFFFFF;
--accent:#3A3AF5;--accent-ink:#FFFFFF;--accent-soft:#E2E4FF;--good:#0B7A4B;--link:#3A3AF5;--bar:#3A3AF5;--tick:#121212;--warn:#B3360B;--warn-bar:#FF5A1F;--warn-soft:#FFE6DA;--focus:#FF5A1F;
--nav-bg:#FFD23F;--nav-ink:#121212;--nav-sub:#121212;--nav-icon:#121212;--nav-hover:#FFE17A;--nav-active-bg:#121212;--nav-active-ink:#FFD23F;--nav-note-bg:#FFFFFF;--nav-border:3px solid #121212;
--radius:14px;--radius-sm:10px;--shadow:4px 4px 0 #121212;--card-border:2.5px solid #121212;--seg-shadow:2px 2px 0 #121212;--btn-shadow:3px 3px 0 #121212;--banner-border:2.5px solid #121212;
--font-body:"Lexend",system-ui,sans-serif;--font-display:"Bungee",system-ui,sans-serif;--font-num:"Lexend",system-ui,sans-serif;--font-label:"Silkscreen",ui-monospace,monospace;
--display-weight:400;--display-tracking:0;--h1-size:34px;
--big-font:"Bungee",system-ui,sans-serif;--big-weight:400;--big-size:29px;
--font-h2:"Lexend",system-ui,sans-serif;--h2-size:19px;--h2-weight:700;--label-tracking:.02em;
--bar-h:18px;--bar-radius:6px;--bar-border:2.5px solid #121212}
/* signature: XP-style block bars and press-in buttons */
.theme-arcade .bar>i{border-radius:3px;background-image:repeating-linear-gradient(90deg,transparent 0 12px,#FFFFFF 12px 15px)}
.theme-arcade .tickmark{top:-7px;bottom:-7px;width:3px}
.theme-arcade .btn{border:2.5px solid #121212;transition:transform .08s,box-shadow .08s}
.theme-arcade .btn:active{transform:translate(2px,2px);box-shadow:1px 1px 0 #121212}
.theme-arcade .bulk .btn{border:2px solid #121212}
.theme-arcade .kpis .kpi:nth-child(1){background:#FFD23F}
.theme-arcade .kpis .kpi:nth-child(2){background:#FF9FCB}
.theme-arcade .kpis .kpi:nth-child(3){background:#8EE3BF}
.theme-arcade .kpis .kpi:nth-child(4){background:#9CCBFF}
.theme-arcade .kpis .kpi .label,.theme-arcade .kpis .kpi .muted,.theme-arcade .kpis .kpi .good{color:#121212}
.theme-arcade .th{font-size:13px;font-weight:400}
.theme-arcade .nav-link{font-size:14px}
.theme-arcade .seg{border:2px solid #121212}
.theme-arcade .chip,.theme-arcade .tag{border:2px solid #121212;background:#FFFFFF}
.theme-arcade .chip-btn,.theme-arcade .pick,.theme-arcade .field,.theme-arcade .textarea{border:2px solid #121212}
.theme-arcade .pill{border:2px solid #121212}
.theme-arcade .datechip{border:2px solid #121212;background:#FFF3C4}
.theme-arcade .brand-mark{border:2px solid #121212;box-shadow:2px 2px 0 #121212}
.theme-arcade .nav-link[aria-current=page]{box-shadow:3px 3px 0 #3A3AF5}
.theme-arcade .drop{border:3px dashed #121212}
.theme-arcade .msg.mine{border:2px solid #121212;box-shadow:3px 3px 0 #121212}
.theme-arcade .msg.theirs{border:2px solid #121212}
.theme-arcade .day{border:2px solid #121212;background:#FFFFFF}
.theme-arcade .day.today{background:#FFD23F;border-color:#121212}
.theme-arcade .day.blank{border:0;background:transparent}
.theme-arcade .cols i,.theme-arcade .minibars i{border:2px solid #121212;border-bottom:0;border-radius:3px 3px 0 0}
.theme-arcade .bulk{box-shadow:4px 4px 0 #3A3AF5}
`
  },
  {
    id: 'lamplight', file: 'theme-4-lamplight.html', label: 'Lamplight',
    blurb: 'For checking your budget late at night: deep indigo, a warm desk-lamp amber for actions, periwinkle bars, wide Unbounded numerals, and a ring around the month that fills as the month goes by.',
    swatches: ['#11132A', '#191C3A', '#EEEDF7', '#FFC46B', '#8EA2FF', '#FF8A5C'],
    fonts: 'https://fonts.googleapis.com/css2?family=Unbounded:wght@400..700&family=Figtree:wght@400;500;600;700&family=Martian+Mono:wght@400;600&display=swap',
    css: `
:root{color-scheme:dark;--bg:#11132A;--surface:#191C3A;--surface-2:#23274D;--inset:#151834;--ink:#EEEDF7;--muted:#A9A9CF;--line:#2E3266;--rule:#272B57;--track:#2C3062;
--accent:#FFC46B;--accent-ink:#1F1505;--accent-soft:#3A3226;--good:#8FDDB0;--link:#FFC46B;--bar:#8EA2FF;--tick:#FFC46B;--warn:#FFA27F;--warn-bar:#FF8A5C;--warn-soft:#3B2427;--focus:#FFC46B;
--nav-bg:#0C0E22;--nav-ink:#EEEDF7;--nav-sub:#A9A9CF;--nav-icon:#8C8DB8;--nav-hover:#191C3A;--nav-active-bg:#FFC46B;--nav-active-ink:#1F1505;--nav-note-bg:#191C3A;--nav-border:1px solid #1E2147;
--radius:20px;--radius-sm:12px;--shadow:none;--card-border:1px solid #262A55;--seg-shadow:0 1px 3px rgba(0,0,0,.45);--banner-border:1px solid #4A3F2A;
--font-body:"Figtree",system-ui,sans-serif;--font-display:"Unbounded",system-ui,sans-serif;--font-num:"Figtree",system-ui,sans-serif;--font-label:"Martian Mono",ui-monospace,monospace;
--display-weight:500;--display-tracking:-.01em;--h1-size:30px;
--big-font:"Unbounded",system-ui,sans-serif;--big-weight:500;--big-size:27px;
--font-h2:"Figtree",system-ui,sans-serif;--h2-size:18px;--h2-weight:700;--label-tracking:.06em}
/* signature: the month as a filling ring */
.theme-lamplight .moon{display:grid;place-items:center;flex:none;width:54px;height:54px;border-radius:50%;background:conic-gradient(var(--accent) 0 70%,var(--track) 70% 100%)}
.theme-lamplight .moon>span{width:42px;height:42px;border-radius:50%;background:var(--bg);display:grid;place-items:center;font:600 12px/1 "Martian Mono",ui-monospace,monospace;color:var(--accent)}
.theme-lamplight .th{font-size:11px;font-weight:400}
.theme-lamplight .dot.due{border-color:var(--accent)}
`
  }
];

const switcher = JSON.stringify(themes.map(({ id, file, label }) => ({ id, file, label })));

for (const t of themes) {
  const html = template
    .replaceAll('__THEME_LABEL__', () => t.label)
    .replaceAll('__THEME_ID__', () => t.id)
    .replace('__FONTS__', () => t.fonts)
    .replace('__THEME_CSS__', () => t.css.trim())
    .replace('__THEMES__', () => switcher)
    .replace('__SHOW_MODES__', () => 'false');
  writeFileSync(join(outDir, t.file), html);
  console.log('wrote', t.file);
}

const index = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Budget theme mockups</title>
<style>
:root{--bg:#F4F5F7;--card:#FFFFFF;--ink:#16191D;--muted:#596270;--line:#E1E4E8}
@media (prefers-color-scheme:dark){:root{--bg:#121417;--card:#1B1E22;--ink:#ECEEF1;--muted:#A2AAB5;--line:#2A2F36}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,sans-serif}
main{max-width:1040px;margin:0 auto;padding:40px 16px 64px}
h1{margin:0;font-size:28px}
p{color:var(--muted);margin:6px 0 0}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,460px),1fr));gap:16px;margin-top:28px}
a.card{display:flex;flex-direction:column;gap:12px;padding:22px;border-radius:16px;background:var(--card);border:1px solid var(--line);color:inherit;text-decoration:none}
a.card:hover,a.card:focus-visible{border-color:var(--ink)}
a.card:focus-visible{outline:3px solid var(--ink);outline-offset:2px}
.sw{display:flex;gap:6px}
.sw i{width:34px;height:34px;border-radius:8px;border:1px solid rgba(127,127,127,.35)}
h2{margin:0;font-size:20px}
.open{font-weight:600}
</style>
</head>
<body>
<main>
  <h1>Budget website: theme mockups</h1>
  <p>Same pages and layout in every theme. Made-up amounts, your real categories. Each page has a theme switcher in the bottom-right corner.</p>
  <div class="grid">
    ${themes.map((t, i) => `<a class="card" href="${t.file}">
      <div class="sw" aria-hidden="true">${t.swatches.map((c) => `<i style="background:${c}"></i>`).join('')}</div>
      <h2>${i + 1}. ${t.label}</h2>
      <p>${t.blurb}</p>
      <span class="open">Open ${t.label} →</span>
    </a>`).join('\n    ')}
  </div>
</main>
</body>
</html>
`;
writeFileSync(join(outDir, 'index.html'), index);
console.log('wrote index.html');
