import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import { Providers } from './providers';
import './globals.css';

// Same type as the IgniteAI site and Browser: Plus Jakarta Sans for everything,
// JetBrains Mono for code. Self-hosted by next/font (no runtime font request).
const sans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-sans',
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
});

const mono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  weight: ['400', '500', '600'],
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'IgniteAI Studio',
  description: 'Spark intelligence from any document.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // Dark-mode-first: html starts with `dark`. ThemeToggle re-applies the user's
  // stored preference on mount. The inline script avoids a light->dark flash for
  // users who chose light previously.
  return (
    <html lang="en" className={`dark ${sans.variable} ${mono.variable}`}>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem('igniteai-theme');if(t==='light'){document.documentElement.classList.remove('dark');}}catch(e){}`,
          }}
        />
      </head>
      <body className="min-h-screen bg-base text-content antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
