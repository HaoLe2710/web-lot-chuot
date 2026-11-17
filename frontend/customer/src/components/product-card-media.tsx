'use client';

import Image from 'next/image';
import { Image as ImageIcon } from 'lucide-react';
import { useState } from 'react';

export function ProductCardMedia({ source, alt }: Readonly<{ source?: string | undefined; alt: string }>) {
  const [failedSource, setFailedSource] = useState('');
  const showImage = source !== undefined && source !== failedSource;

  return <>
    {showImage ? <Image
      src={source}
      alt={alt}
      fill
      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
      className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      onError={() => setFailedSource(source)}
    /> : <span className="grid h-16 w-16 place-items-center rounded-[1.4rem] border border-white bg-white/80 text-vivid-cobalt shadow-sm" aria-hidden="true"><ImageIcon className="h-7 w-7" /></span>}
    {(!source || !showImage) && <span className="absolute bottom-4 left-4 text-[11px] font-medium text-muted">Ảnh sản phẩm đang được cập nhật</span>}
  </>;
}
