import type { ReactNode } from 'react';
import { AVATAR_SYMBOLS, type AvatarSymbol } from '@/lib/constants';

/** Small line drawings used as profile pictures. Nothing is uploaded: a profile picks one drawing and one color. */
const DRAWINGS: Record<AvatarSymbol, ReactNode> = {
  bird: <><path d="M3 15c0-5 4-9 9-9 2.2 0 4 .9 5 3l4 1-4 1.3c-.3 5-4 8.7-9 8.7-3 0-5-1.5-5-5z" /><path d="M5 19l-2.5 2.5" /><circle cx="15" cy="10" r=".9" fill="currentColor" /></>,
  cat: <><path d="M4 20V5l4.5 3.5h7L20 5v15z" /><circle cx="9" cy="13" r=".9" fill="currentColor" /><circle cx="15" cy="13" r=".9" fill="currentColor" /><path d="M11 16.5l1 1 1-1" /></>,
  fox: <><path d="M3 4l5.5 4h7L21 4l-1 9-8 8-8-8z" /><circle cx="9" cy="12" r=".9" fill="currentColor" /><circle cx="15" cy="12" r=".9" fill="currentColor" /><path d="M11 17h2" /></>,
  owl: <><path d="M5 4l3.5 2.2h7L19 4v10a7 7 0 0 1-14 0z" /><circle cx="9.5" cy="11" r="2" /><circle cx="14.5" cy="11" r="2" /><path d="M12 13.5l-1 2h2z" /></>,
  fish: <><path d="M2.5 12c3-5.5 9-6.5 14-2.2l5-2.8v10l-5-2.8c-5 4.3-11 3.3-14-2.2z" /><circle cx="8" cy="11" r=".9" fill="currentColor" /></>,
  turtle: <><path d="M4 15a8 6.5 0 0 1 16 0z" /><path d="M20 12.5a2 2 0 1 1 2.5 1.5" /><path d="M7 15v3M17 15v3M10 9l1 6M14 9l-1 6" /></>,
  rocket: <><path d="M12 2c3.2 3 4.3 7 4.3 11l-4.3 3-4.3-3C7.7 9 8.8 5 12 2z" /><circle cx="12" cy="9" r="1.6" /><path d="M7.7 12.5L5 17l3-1.2M16.3 12.5L19 17l-3-1.2M10 18.5L12 22l2-3.5" /></>,
  gamepad: <><path d="M6.5 7.5h11a4.5 4.5 0 0 1 4.4 5.4l-.6 3a3 3 0 0 1-5 1.6l-1.5-1.5h-5.6L7.7 17.5a3 3 0 0 1-5-1.6l-.6-3A4.5 4.5 0 0 1 6.5 7.5z" /><path d="M8 10.5v3M6.5 12h3" /><circle cx="15.2" cy="11" r=".9" fill="currentColor" /><circle cx="17.5" cy="13" r=".9" fill="currentColor" /></>,
  coffee: <><path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" /><path d="M17 10h1.5a2.2 2.2 0 0 1 0 4.4H17M8 3v2.5M12 3v2.5" /></>,
  leaf: <><path d="M5 19C5 9.5 11 4 20 4c0 9.5-5.5 15-15 15z" /><path d="M5 19l8-8" /></>,
  mountain: <><path d="M2 20l7-12.5 4 7 3-4.5L22 20z" /><path d="M9 7.5l-2 3.5 2-.8 1.6 1" /></>,
  moon: <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" /></>,
  bolt: <path d="M13 2L4 14h7l-1 8 9-12h-7z" />,
  star: <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />,
  planet: <><circle cx="12" cy="12" r="5" /><ellipse cx="12" cy="12" rx="10" ry="3.5" transform="rotate(-22 12 12)" /></>,
};

/** Dark drawing on a light color, light drawing on a dark one. */
function readableOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#14142B';
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.32 ? '#14142B' : '#FFFFFF';
}

export function Avatar({ color, symbol, initial, size = 32, style }: { color: string; symbol?: string; initial: string; size?: number; style?: React.CSSProperties }) {
  const drawing = symbol && (AVATAR_SYMBOLS as readonly string[]).includes(symbol) ? DRAWINGS[symbol as AvatarSymbol] : null;
  return (
    <span className="avatar" aria-hidden="true" style={{ background: color, color: readableOn(color), width: size, height: size, fontSize: Math.round(size * 0.44), ...style }}>
      {drawing ? (
        <svg width={Math.round(size * 0.62)} height={Math.round(size * 0.62)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{drawing}</svg>
      ) : initial}
    </span>
  );
}
