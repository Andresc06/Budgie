import { NextResponse, type NextRequest } from 'next/server';

/**
 * Runs before every request. Two jobs:
 *
 * 1. Only answer requests addressed to this computer by a name we expect. Without this, a web page you happen to
 *    visit could point its own domain at 127.0.0.1 ("DNS rebinding") and then talk to Budgie as if it were that
 *    site, which is dangerous for a profile that opens with one click. A hosted site (Turso) has a real domain, so
 *    it skips this check. Add more names with BUDGIE_ALLOWED_HOSTS=name1,name2.
 * 2. Add the standard browser protections (no framing, no guessing file types, no leaking the address elsewhere,
 *    and a content policy that only lets the page load its own code).
 */
const LOCAL_NAME = /^(localhost|\[::1\]|127(\.\d{1,3}){3}|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}|169\.254(\.\d{1,3}){2}|[a-z0-9-]+\.local)$/i;

export function hostAllowed(hostHeader: string | null, extra = process.env.BUDGIE_ALLOWED_HOSTS ?? '', hosted = Boolean(process.env.TURSO_DATABASE_URL) || process.env.BUDGIE_DEMO === '1'): boolean {
  if (hosted) return true;
  if (!hostHeader) return false;
  const name = hostHeader.replace(/:\d+$/, '').toLowerCase();
  if (LOCAL_NAME.test(name)) return true;
  return extra.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).includes(name);
}

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export function proxy(req: NextRequest) {
  if (!hostAllowed(req.headers.get('host'))) return new NextResponse('Unknown host.', { status: 421 });
  const res = NextResponse.next();
  res.headers.set('X-Frame-Options', 'DENY');
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('Referrer-Policy', 'no-referrer');
  res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  if (process.env.NODE_ENV === 'production') res.headers.set('Content-Security-Policy', CSP);
  if (req.nextUrl.protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https') {
    res.headers.set('Strict-Transport-Security', 'max-age=31536000');
  }
  return res;
}

export const config = { matcher: ['/((?!_next/static|_next/image).*)'] };
