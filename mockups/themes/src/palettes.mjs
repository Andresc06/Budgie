// Color palettes for the original design (light + dark tokens). Shared by build-colors.mjs and build-v2.mjs.
export const FONTS = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap';

// The original design's shape and type; identical in every color file.
export const STYLE = `--radius:16px;--radius-sm:10px;--shadow:none;--card-border:1px solid var(--line);--seg-shadow:0 1px 2px rgba(0,0,0,.08);--banner-border:0;
--font-body:Inter,system-ui,-apple-system,sans-serif;--font-display:"Space Grotesk",Inter,sans-serif;--font-num:Inter,system-ui,sans-serif;--font-label:Inter,system-ui,sans-serif;
--display-weight:600;--display-tracking:-.01em;--h1-size:32px;--big-size:34px;--label-tracking:.04em;
--nav-bg:var(--surface);--nav-ink:var(--ink);--nav-sub:var(--muted);--nav-icon:var(--muted);--nav-hover:var(--surface-2);--nav-active-bg:var(--accent-soft);--nav-active-ink:var(--link);--nav-note-bg:var(--surface-2);--nav-border:1px solid var(--line);`;

export const tokens = (c) => Object.entries(c).map(([k, v]) => `--${k}:${v}`).join(';') + ';';

export const palettes = [
  {
    id: 'budgie', file: 'color-0-budgie.html', label: 'Budgie', note: 'The default: a fresh green on soft gray, like the logo.',
    light: { bg:'#F5F5F7', surface:'#FFFFFF', 'surface-2':'#EEEEF1', inset:'#F5F5F7', ink:'#1D1D1F', muted:'#636368', line:'#E5E5EA', rule:'#E5E5EA', track:'#E7E7EB',
      accent:'#178A4C', 'accent-ink':'#FFFFFF', 'accent-soft':'#E3F5EA', link:'#127A42', good:'#127A42', bar:'#22A55F', tick:'rgba(29,29,31,.55)',
      warn:'#9A4A06', 'warn-bar':'#E8890C', 'warn-soft':'#FDF0E2', focus:'#178A4C' },
    dark: { bg:'#000000', surface:'#1C1C1E', 'surface-2':'#2C2C2E', inset:'#111113', ink:'#F5F5F7', muted:'#A1A1A6', line:'#2C2C2E', rule:'#2C2C2E', track:'#2C2C2E',
      accent:'#32D583', 'accent-ink':'#04261A', 'accent-soft':'#12301F', link:'#32D583', good:'#32D583', bar:'#32D583', tick:'rgba(245,245,247,.55)',
      warn:'#FFB454', 'warn-bar':'#FF9F0A', 'warn-soft':'#3A2810', focus:'#32D583' }
  },
  {
    id: 'teal', file: 'color-1-teal.html', label: 'Teal', note: 'The original colors, for comparison.',
    light: { bg:'#F5F6F8', surface:'#FFFFFF', 'surface-2':'#EEF0F3', inset:'#F5F6F8', ink:'#16191D', muted:'#596270', line:'#E3E6EA', rule:'#E3E6EA', track:'#E9ECEF',
      accent:'#0F766E', 'accent-ink':'#FFFFFF', 'accent-soft':'#E2F3F0', link:'#0F766E', good:'#0F766E', bar:'#0F766E', tick:'rgba(22,25,29,.55)',
      warn:'#9A4A06', 'warn-bar':'#C2410C', 'warn-soft':'#FDF0E2', focus:'#0F766E' },
    dark: { bg:'#0F1113', surface:'#181B1F', 'surface-2':'#22262B', inset:'#0F1113', ink:'#ECEEF1', muted:'#A2AAB5', line:'#2A2F36', rule:'#2A2F36', track:'#2A2F36',
      accent:'#2DD4BF', 'accent-ink':'#0B2A26', 'accent-soft':'#11302C', link:'#2DD4BF', good:'#2DD4BF', bar:'#2DD4BF', tick:'rgba(236,238,241,.55)',
      warn:'#FDBA74', 'warn-bar':'#F08A4B', 'warn-soft':'#3A2410', focus:'#2DD4BF' }
  },
  {
    id: 'ocean', file: 'color-2-ocean.html', label: 'Ocean', note: 'Calm blue with cool grays. Green for good news, orange for over budget.',
    light: { bg:'#F3F6FA', surface:'#FFFFFF', 'surface-2':'#EBF0F7', inset:'#F3F6FA', ink:'#121A26', muted:'#56627A', line:'#DFE5EE', rule:'#DFE5EE', track:'#E4EAF2',
      accent:'#2457D6', 'accent-ink':'#FFFFFF', 'accent-soft':'#E6EDFC', link:'#2457D6', good:'#1E7B4F', bar:'#2457D6', tick:'rgba(18,26,38,.55)',
      warn:'#9A4A06', 'warn-bar':'#C2410C', 'warn-soft':'#FDF0E2', focus:'#2457D6' },
    dark: { bg:'#0D1117', surface:'#151B24', 'surface-2':'#1D2430', inset:'#0D1117', ink:'#E8EDF5', muted:'#A0ABBD', line:'#263042', rule:'#263042', track:'#263042',
      accent:'#6EA1FF', 'accent-ink':'#0A1A3A', 'accent-soft':'#15264A', link:'#8AB4FF', good:'#5FD39A', bar:'#6EA1FF', tick:'rgba(232,237,245,.55)',
      warn:'#FDBA74', 'warn-bar':'#F08A4B', 'warn-soft':'#3A2410', focus:'#8AB4FF' }
  },
  {
    id: 'navy', file: 'color-3-navy.html', label: 'Navy & Emerald', note: 'Dark navy menu with money-green highlights.',
    light: { bg:'#F3F5F8', surface:'#FFFFFF', 'surface-2':'#EDF0F4', inset:'#F3F5F8', ink:'#0F1B2D', muted:'#556274', line:'#E0E5EC', rule:'#E0E5EC', track:'#E6EAF0',
      accent:'#0E7C57', 'accent-ink':'#FFFFFF', 'accent-soft':'#E0F3EB', link:'#0E7C57', good:'#0E7C57', bar:'#0E7C57', tick:'rgba(15,27,45,.55)',
      warn:'#9A4A06', 'warn-bar':'#C2410C', 'warn-soft':'#FDF0E2', focus:'#0E7C57',
      'nav-bg':'#0F1B2D', 'nav-ink':'#E9EEF5', 'nav-sub':'#9AA8BC', 'nav-icon':'#8A99AE', 'nav-hover':'#17283F', 'nav-active-bg':'#1C3352', 'nav-active-ink':'#FFFFFF', 'nav-note-bg':'#17283F', 'nav-border':'0' },
    dark: { bg:'#0B1220', surface:'#121A2A', 'surface-2':'#1A2436', inset:'#0B1220', ink:'#E6ECF4', muted:'#9EABBF', line:'#223047', rule:'#223047', track:'#223047',
      accent:'#34D399', 'accent-ink':'#04261A', 'accent-soft':'#0F2E25', link:'#34D399', good:'#34D399', bar:'#34D399', tick:'rgba(230,236,244,.55)',
      warn:'#FDBA74', 'warn-bar':'#F08A4B', 'warn-soft':'#3A2410', focus:'#34D399',
      'nav-bg':'#070D18', 'nav-hover':'#121A2A', 'nav-active-bg':'#17243A', 'nav-note-bg':'#121A2A' },
    extra: `.theme-navy .nav-link[aria-current=page] svg{color:#34D399}
.theme-navy .nav-link[aria-current=page] .badge{background:#34D399;color:#04261A}`
  },
  {
    id: 'plum', file: 'color-4-plum.html', label: 'Plum', note: 'Soft violet accent on lavender-gray.',
    light: { bg:'#F7F6FB', surface:'#FFFFFF', 'surface-2':'#F0EEF6', inset:'#F7F6FB', ink:'#1B1726', muted:'#5E5872', line:'#E6E3EF', rule:'#E6E3EF', track:'#ECE9F3',
      accent:'#6D3FD1', 'accent-ink':'#FFFFFF', 'accent-soft':'#EFE9FC', link:'#6D3FD1', good:'#1E7B4F', bar:'#6D3FD1', tick:'rgba(27,23,38,.55)',
      warn:'#9A4A06', 'warn-bar':'#C2410C', 'warn-soft':'#FDF0E2', focus:'#6D3FD1' },
    dark: { bg:'#110F17', surface:'#1A1722', 'surface-2':'#241F2F', inset:'#110F17', ink:'#EEEBF5', muted:'#ABA5BE', line:'#2D2839', rule:'#2D2839', track:'#2D2839',
      accent:'#B49CFF', 'accent-ink':'#1C1238', 'accent-soft':'#2A2142', link:'#C4B2FF', good:'#6EDBA3', bar:'#B49CFF', tick:'rgba(238,235,245,.55)',
      warn:'#FDBA74', 'warn-bar':'#F08A4B', 'warn-soft':'#3A2410', focus:'#C4B2FF' }
  },
  {
    id: 'berry', file: 'color-5-berry.html', label: 'Berry', note: 'Raspberry accent on a blush background. Over-budget turns amber so it never looks like the accent.',
    light: { bg:'#FAF6F7', surface:'#FFFFFF', 'surface-2':'#F4EDEF', inset:'#FAF6F7', ink:'#22161B', muted:'#66565D', line:'#EDE3E6', rule:'#EDE3E6', track:'#F1E8EB',
      accent:'#BE185D', 'accent-ink':'#FFFFFF', 'accent-soft':'#FCE7F1', link:'#BE185D', good:'#1E7B4F', bar:'#BE185D', tick:'rgba(34,22,27,.55)',
      warn:'#8A5300', 'warn-bar':'#B86E00', 'warn-soft':'#FDF1DC', focus:'#BE185D' },
    dark: { bg:'#140F12', surface:'#1E171B', 'surface-2':'#2A2025', inset:'#140F12', ink:'#F4ECEF', muted:'#B9A8B0', line:'#33272D', rule:'#33272D', track:'#33272D',
      accent:'#F472B6', 'accent-ink':'#3A0A20', 'accent-soft':'#3A1528', link:'#F9A8D4', good:'#6EDBA3', bar:'#F472B6', tick:'rgba(244,236,239,.55)',
      warn:'#FCD34D', 'warn-bar':'#F5B83D', 'warn-soft':'#3A2E10', focus:'#F9A8D4' }
  }
];
