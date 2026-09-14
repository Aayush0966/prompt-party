import type { Metadata, Viewport } from 'next';
import { Bagel_Fat_One, Bricolage_Grotesque } from 'next/font/google';
import './globals.css';

const display = Bagel_Fat_One({ weight: '400', subsets: ['latin'], variable: '--font-display' });
const body = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-body' });

export const metadata: Metadata = {
  title: 'Prompt Party',
  description: 'Write a prompt, let the AI draw it, then guess who wrote what.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#3DB8FF',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${display.variable} ${body.variable}`}>
      <body>{children}</body>
    </html>
  );
}
