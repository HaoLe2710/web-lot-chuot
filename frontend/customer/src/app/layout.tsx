import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'deskmat | Lót chuột cho góc làm việc',
  description: 'Khám phá những mẫu lót chuột cho không gian làm việc và gaming setup.',
  openGraph: {
    title: 'deskmat | Lót chuột cho góc làm việc',
    description: 'Khám phá những mẫu lót chuột cho không gian làm việc và gaming setup.',
    type: 'website',
  },
  twitter: {
    card: 'summary',
    title: 'deskmat | Lót chuột cho góc làm việc',
    description: 'Khám phá những mẫu lót chuột cho không gian làm việc và gaming setup.',
  },
};

export const viewport: Viewport = { themeColor: '#FAFAFA' };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi">
      <head>
        <link rel="preload" href="/fonts/alata-regular.ttf" as="font" type="font/ttf" crossOrigin="anonymous" />
      </head>
      <body>{children}</body>
    </html>
  );
}
