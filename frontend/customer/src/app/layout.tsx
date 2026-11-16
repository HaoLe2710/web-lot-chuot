import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Cửa hàng in theo thiết kế',
  description: 'Nền tảng sản phẩm in và tùy chỉnh đang được khởi tạo.',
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
