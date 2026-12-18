import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/gabarito';
import '@fontsource-variable/atkinson-hyperlegible-next';
import './palettes.css';
import './mockup.css';
import './app.css';
import './budgie.css';
import './responsive.css';
import { getCurrentProfile } from '@/lib/auth/guard';

export const metadata: Metadata = {
  title: { default: 'Budgie', template: '%s · Budgie' },
  description: 'Budgie is a private budget for a household: spending, savings, bills and shared costs in one place.',
  applicationName: 'Budgie',
  // private app behind a login: keep it out of search results and AI crawlers
  robots: { index: false, follow: false },
  openGraph: { title: 'Budgie', description: 'A private budget for a household.', siteName: 'Budgie', type: 'website' },
};

// Fill the whole screen on phones with a notch, and let the page use the full width.
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const profile = await getCurrentProfile();
  return (
    <html lang="en" data-palette={profile?.palette ?? 'budgie'} data-mode={profile && profile.mode !== 'auto' ? profile.mode : undefined}>
      <body>{children}</body>
    </html>
  );
}
