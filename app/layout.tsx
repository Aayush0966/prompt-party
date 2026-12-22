import type { Metadata, Viewport } from 'next';
import Script from "next/script";
import { Bagel_Fat_One, Bricolage_Grotesque } from 'next/font/google';
import './globals.css';

const display = Bagel_Fat_One({ weight: '400', subsets: ['latin'], variable: '--font-display' });
const body = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-body' });

export const metadata: Metadata = {
  title: 'Prompt Party',
  description: 'Write a prompt, let the AI draw it, then guess who wrote what.',
  metadataBase: new URL('https://promptparty.lowkeybuilds.dev'),
  openGraph: {
    title: 'Prompt Party',
    description: 'Write a prompt, let the AI draw it, then guess who wrote what.',
    type: 'website',
    // Social image is the static public/cover.webp (960x640, landing page cover art).
    images: [{ url: '/cover.webp', width: 960, height: 640, alt: 'Prompt Party — write a prompt, AI draws it, guess who wrote what' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Prompt Party',
    description: 'Write a prompt, let the AI draw it, then guess who wrote what.',
    images: ['/cover.webp'],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#FFD43B',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${display.variable} ${body.variable}`}>
      <body>{children}<Script src="https://apogee.lowkeybuilds.dev/tracker.js" data-site="cctba2lgkbmhamrj1fm33lq17" strategy="afterInteractive" /></body>
    </html>
  );
}
