'use client';

import Image from 'next/image';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Image as ImageIcon, Maximize2, X } from 'lucide-react';
import type { PublicProduct } from '@pod/global';

export function ProductImageGallery({
  product,
  selectedVariantId,
  fallbackSource,
}: Readonly<{ product: PublicProduct; selectedVariantId: string; fallbackSource?: string | undefined }>) {
  const [selectedMediaId, setSelectedMediaId] = useState('');
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [failedDisplayIds, setFailedDisplayIds] = useState<string[]>([]);
  const [failedThumbnailIds, setFailedThumbnailIds] = useState<string[]>([]);
  const [loadedImageId, setLoadedImageId] = useState('');
  const variantMedia = product.variants.find((variant) => variant.id === selectedVariantId)?.media;
  const gallery = useMemo(() => {
    const current = variantMedia && variantMedia.length > 0 ? variantMedia : product.media;
    return [...current].sort((left, right) => left.sortOrder - right.sortOrder);
  }, [product.media, product.variants, selectedVariantId, variantMedia]);
  const visibleGallery = useMemo(() => gallery.filter((item) => !failedDisplayIds.includes(item.id)), [failedDisplayIds, gallery]);
  const selectedMedia = visibleGallery.find((item) => item.id === selectedMediaId) ?? visibleGallery.find((item) => item.isPrimary) ?? visibleGallery[0];
  const selectedIndex = selectedMedia ? visibleGallery.findIndex((item) => item.id === selectedMedia.id) : -1;
  const displaySource = selectedMedia?.url ?? fallbackSource;

  useEffect(() => {
    if (!visibleGallery.some((item) => item.id === selectedMediaId)) {
      setSelectedMediaId((visibleGallery.find((item) => item.isPrimary) ?? visibleGallery[0])?.id ?? '');
    }
  }, [selectedMediaId, visibleGallery]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLightboxOpen(false);
      if (event.key === 'ArrowLeft') selectAdjacent(-1);
      if (event.key === 'ArrowRight') selectAdjacent(1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen, selectedIndex, visibleGallery]);

  function selectAdjacent(direction: -1 | 1) {
    if (visibleGallery.length < 2 || selectedIndex < 0) return;
    const next = (selectedIndex + direction + visibleGallery.length) % visibleGallery.length;
    const item = visibleGallery[next];
    if (item) setSelectedMediaId(item.id);
  }

  function markDisplayFailed(mediaId: string) {
    setFailedDisplayIds((current) => current.includes(mediaId) ? current : [...current, mediaId]);
    setLoadedImageId((current) => current === mediaId ? '' : current);
  }

  return <section aria-label="Ảnh sản phẩm" className="min-w-0">
    <div className="relative aspect-[4/3] overflow-hidden bg-subtle sm:aspect-[16/9]">
      {displaySource ? <>
        {selectedMedia && loadedImageId !== selectedMedia.id && <div aria-hidden="true" className="absolute inset-0 animate-pulse bg-subtle" />}
        <Image src={displaySource} alt={product.name} fill priority sizes="(max-width: 1024px) 100vw, 52vw" className="object-contain" onLoad={() => selectedMedia && setLoadedImageId(selectedMedia.id)} onError={() => selectedMedia && markDisplayFailed(selectedMedia.id)} />
        <button type="button" aria-label="Phóng to ảnh sản phẩm" onClick={() => setLightboxOpen(true)} className="absolute bottom-4 right-4 grid h-11 w-11 place-items-center rounded-lg border border-line bg-white/95 text-ink shadow-sm focus-visible:outline-2 focus-visible:outline-ink"><Maximize2 className="h-5 w-5" aria-hidden="true" /></button>
      </> : <div className="grid h-full place-items-center"><div className="text-center"><span className="mx-auto grid h-16 w-16 place-items-center rounded-lg border border-line bg-white text-muted"><ImageIcon className="h-8 w-8" aria-hidden="true" /></span><p className="mt-4 text-sm text-muted">Ảnh sản phẩm đang được cập nhật.</p></div></div>}
    </div>
    {visibleGallery.length > 1 && <div className="mt-3 flex items-center gap-2">
      <button type="button" aria-label="Ảnh trước" onClick={() => selectAdjacent(-1)} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-line bg-white text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"><ArrowLeft className="h-4 w-4" aria-hidden="true" /></button>
      <div role="group" aria-label="Chọn ảnh sản phẩm" className="flex min-w-0 flex-1 gap-2 overflow-x-auto py-1">
        {visibleGallery.map((item, index) => <button key={item.id} type="button" aria-label={`Chọn ảnh ${index + 1}`} aria-pressed={item.id === selectedMedia?.id} onClick={() => setSelectedMediaId(item.id)} className={`relative h-16 w-20 shrink-0 overflow-hidden rounded-lg border bg-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${item.id === selectedMedia?.id ? 'border-ink ring-2 ring-ink/20' : 'border-line'}`}>
          {failedThumbnailIds.includes(item.id) ? <ImageIcon className="absolute inset-0 m-auto h-5 w-5 text-muted" aria-hidden="true" /> : <Image src={item.thumbnailUrl} alt="" fill sizes="64px" className="object-cover" onError={() => setFailedThumbnailIds((current) => current.includes(item.id) ? current : [...current, item.id])} />}
        </button>)}
      </div>
      <button type="button" aria-label="Ảnh tiếp theo" onClick={() => selectAdjacent(1)} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-line bg-white text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"><ArrowRight className="h-4 w-4" aria-hidden="true" /></button>
    </div>}
    {lightboxOpen && displaySource && <div role="dialog" aria-modal="true" aria-label="Ảnh sản phẩm phóng to" className="fixed inset-0 z-50 grid place-items-center bg-ink/85 p-4" onClick={() => setLightboxOpen(false)}>
      <div className="relative h-[min(84vh,54rem)] w-full max-w-6xl" onClick={(event) => event.stopPropagation()}>
        <Image src={displaySource} alt={product.name} fill sizes="100vw" className="object-contain" onError={() => selectedMedia && markDisplayFailed(selectedMedia.id)} />
        {visibleGallery.length > 1 && <><button type="button" aria-label="Ảnh trước" onClick={() => selectAdjacent(-1)} className="absolute left-3 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white text-deep-ink"><ArrowLeft className="h-5 w-5" aria-hidden="true" /></button><button type="button" aria-label="Ảnh tiếp theo" onClick={() => selectAdjacent(1)} className="absolute right-3 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white text-deep-ink"><ArrowRight className="h-5 w-5" aria-hidden="true" /></button></>}
        <button type="button" aria-label="Đóng phóng to" onClick={() => setLightboxOpen(false)} className="absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-full bg-white text-deep-ink"><X className="h-5 w-5" aria-hidden="true" /></button>
      </div>
    </div>}
  </section>;
}
