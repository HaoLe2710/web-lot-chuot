import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Quản trị POD Commerce',
  description: 'Khu vực quản trị nền tảng sản phẩm in theo yêu cầu.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
