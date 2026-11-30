import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';

const arabic = localFont({
  src: '../../public/ibm-plex-sans-arabic.ttf',
  variable: '--font-arabic',
  display: 'swap',
});
// «عام الحرف اليدوية»: wordmark (Black, with kashida) and headlines (Bold). See design/fonts/FONT-SOURCE.md.
const display = localFont({
  src: [
    { path: './design/fonts/year-of-handicrafts-bold.woff2', weight: '700', style: 'normal' },
    { path: './design/fonts/year-of-handicrafts-black.woff2', weight: '900', style: 'normal' },
  ],
  variable: '--font-display',
  display: 'swap',
});
export const metadata: Metadata = {
  title: 'مدار | آخر الأخبار من مصادرها',
  description: 'أخبار تُرصد من مصادرها المعتمدة، مع رابط كل خبر إلى مصدره.',
};
export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#332001' },
    { media: '(prefers-color-scheme: dark)', color: '#1f1400' },
  ],
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ar" dir="rtl">
      <body className={`${arabic.variable} ${display.variable}`}>{children}</body>
    </html>
  );
}
