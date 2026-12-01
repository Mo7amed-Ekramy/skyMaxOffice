import type { Metadata } from 'next';
import './globals.css';
import './brand.css';
export const metadata: Metadata = {
  title: 'SkyMax Holidays · Office services',
  description: 'Order drinks, request cleaning, and keep the office workday moving.',
  ...(process.env.NEXT_PUBLIC_REVIEW_MODE !== '1' && {
    manifest: '/office.webmanifest',
    icons: { apple: '/brand/office-icon-192.png' },
  }),
};
const restoreTheme = `try {
  const theme = localStorage.getItem('office-theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch {}`;

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: restoreTheme }} /></head>
    <body>{children}</body>
  </html>;
}
