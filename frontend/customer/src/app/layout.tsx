import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Cửa hàng in theo thiết kế',
  description: 'Khám phá các sản phẩm in theo thiết kế được xuất bản từ catalog cửa hàng.',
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
