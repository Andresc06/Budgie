/** The Budgie mark: a small bird on a rounded green tile. Decorative: the name is always written next to it. */
export function Logo({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="15" fill="var(--accent)" />
      <path d="M15 40c0-11 8-19 19-19 6 0 10 2.6 12.5 6.4L53 30l-6.4 2.2C46 42.4 39 50 29 50c-8 0-14-4-14-10z" fill="var(--accent-ink)" />
      <path d="M26 38c4 .2 8-1.6 11-5-1 6-5.5 10-11 10.5z" fill="var(--accent)" opacity=".35" />
      <circle cx="39.5" cy="29" r="2.2" fill="var(--ink)" />
      <path d="M24 49l-5 7M31 50l-3 6.5" stroke="var(--accent-ink)" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
