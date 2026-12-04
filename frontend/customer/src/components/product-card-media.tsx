'use client';

import Image from 'next/image';
import { Image as ImageIcon } from 'lucide-react';
import { useState } from 'react';

export function ProductCardMedia({ source, alt, eager = false }: Readonly<{ source?: string | undefined; alt: string; eager?: boolean }>) {
  const [failedSource, setFailedSource] = useState('');
  const showImage = source !== undefined && source !== failedSource;

  return <div className="relative grid h-full w-full place-items-center">
    {showImage ? <Image
      src={source}
      alt={alt}
      fill
      loading={eager ? 'eager' : 'lazy'}
      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
      className="object-contain"
      onError={() => setFailedSource(source)}
    /> : <span className="grid h-16 w-16 place-items-center border border-line bg-white text-muted" aria-label="Ảnh sản phẩm đang được cập nhật"><ImageIcon className="h-7 w-7" aria-hidden="true" /><span className="sr-only">Ảnh sản phẩm đang được cập nhật</span></span>}
  </div>;
}
