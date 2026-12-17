'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export const POINTER_KEY = 'budget.txPointer';

/**
 * A card that floats in front of the page, next to where you double-clicked, so you can edit without scrolling.
 * On a narrow screen it becomes a sheet at the bottom. Escape or a click outside closes it.
 */
export function FloatingPanel({ label, closeHref, children }: { label: string; closeHref: string; children: React.ReactNode }) {
  const router = useRouter();
  const ref = useRef<HTMLElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const vw = window.innerWidth, vh = window.innerHeight;
      if (vw < 700) { setPos(null); return; }
      let x = vw / 2, y = vh / 3;
      try { const p = JSON.parse(sessionStorage.getItem(POINTER_KEY) ?? 'null'); if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) { x = p.x; y = p.y; } } catch { /* use the default */ }
      const w = el.offsetWidth, h = el.offsetHeight;
      // to the right of the pointer if there is room, otherwise to its left; vertically so the pointer sits near the top
      const left = x + 20 + w <= vw - 8 ? x + 20 : Math.max(8, x - 20 - w);
      const top = Math.min(Math.max(8, y - 60), Math.max(8, vh - h - 8));
      setPos({ left, top });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) router.push(closeHref, { scroll: false }); };
    // a click anywhere outside the card closes it (clicks inside a pop-up that opened from the card don't count)
    let pending: ReturnType<typeof setTimeout> | undefined;
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || ref.current?.contains(t)) return;
      if (document.querySelector('dialog[open]')) return;
      // a click on a transaction might be the first half of a double-click that switches the card to it: wait for that
      if (t.closest?.('.tx-row')) { clearTimeout(pending); pending = setTimeout(() => router.push(closeHref, { scroll: false }), 450); return; }
      router.push(closeHref, { scroll: false });
    };
    const onDouble = () => clearTimeout(pending);
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('dblclick', onDouble);
    return () => { clearTimeout(pending); window.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown); document.removeEventListener('dblclick', onDouble); };
  }, [router, closeHref]);

  return (
    <aside ref={ref} className="card floating-panel" aria-label={label} style={pos ? { left: pos.left, top: pos.top } : undefined}>
      {children}
    </aside>
  );
}
