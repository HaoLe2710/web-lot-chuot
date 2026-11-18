'use client';

import Image from 'next/image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Image as ImageIcon, LoaderCircle, Maximize2, RotateCw, Star, Trash2, Upload, X } from 'lucide-react';
import type { ProductMediaItem, ProductMediaUploadIntent, ProductMediaUploadInput } from '@pod/global';
import { api } from '@/lib/api';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

type VariantOption = Readonly<{ id: string; sku: string }>;
type UploadState = 'queued' | 'uploading' | 'failed' | 'complete';
interface UploadRow {
  id: string;
  file: File;
  state: UploadState;
  message?: string | undefined;
  intent?: ProductMediaUploadIntent | undefined;
  attempted?: boolean;
  progress?: number;
  previewUrl?: string | undefined;
  retryable?: boolean;
}

function fileType(value: string): ProductMediaUploadInput['mimeType'] | null {
  if (value === 'image/jpeg' || value === 'image/png' || value === 'image/webp') return value;
  return null;
}

function formatBytes(value: number): string {
  return value < 1024 * 1024 ? `${Math.max(1, Math.round(value / 1024))} KB` : `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function safeUploadMessage(code: string | undefined): string {
  if (code === 'MEDIA_PROVIDER_NOT_CONFIGURED') return 'Media service chưa được cấu hình. Báo quản trị viên kiểm tra môi trường API.';
  if (code === 'PRODUCT_MEDIA_LIMIT_REACHED') return 'Bộ sưu tập đã đạt giới hạn ảnh. Gỡ ảnh cũ trước khi tải thêm.';
  if (code === 'MEDIA_UPLOAD_EXPIRED') return 'Lượt tải đã hết hạn. Hãy thử lại để tạo lượt mới.';
  if (code === 'MEDIA_PROVIDER_UNAVAILABLE') return 'Media service chưa xác minh được ảnh. Giữ nguyên trạng thái và thử lại sau.';
  if (code === 'MEDIA_PROVIDER_ASSET_NOT_FOUND') return 'Cloudinary chưa xác nhận ảnh đã tải. Hãy thử lại để tiếp tục an toàn.';
  return 'Không tải hoặc xác minh được ảnh. Kiểm tra file rồi thử lại.';
}

export function ProductMediaManager({
  productId,
  variants,
}: Readonly<{ productId: string; variants: VariantOption[] }>) {
  const [media, setMedia] = useState<ProductMediaItem[]>([]);
  const [uploads, setUploads] = useState<UploadRow[]>([]);
  const [targetVariantId, setTargetVariantId] = useState('');
  const [sourceMediaId, setSourceMediaId] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lightbox, setLightbox] = useState<ProductMediaItem | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const previewUrls = useRef(new Map<string, string>());

  const loadMedia = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api.GET('/api/v1/admin/catalog/products/{id}/media', { params: { path: { id: productId } } });
      if (result.error) {
        setError('Không tải được thư viện ảnh của sản phẩm.');
        return;
      }
      setMedia(result.data.data);
      setError('');
    } catch {
      setError('Không tải được thư viện ảnh của sản phẩm.');
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => { void loadMedia(); }, [loadMedia]);
  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setLightbox(null); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightbox]);
  useEffect(() => () => {
    for (const previewUrl of previewUrls.current.values()) URL.revokeObjectURL(previewUrl);
    previewUrls.current.clear();
  }, []);

  const currentScope = targetVariantId || null;
  const gallery = useMemo(() => media
    .filter((item) => item.variantId === currentScope && item.status === 'READY')
    .sort((left, right) => left.sortOrder - right.sortOrder), [currentScope, media]);
  const productGallery = useMemo(() => media
    .filter((item) => item.variantId === null && item.status === 'READY')
    .sort((left, right) => left.sortOrder - right.sortOrder), [media]);
  const variantGalleryIds = new Set(gallery.map((item) => item.id));
  const availableProductMedia = productGallery.filter((item) => !variantGalleryIds.has(item.id));
  const hasPendingUpload = media.some((item) => item.status === 'UPLOADING');
  const maxUploadActive = busy || hasPendingUpload || uploads.some((upload) => upload.state === 'uploading');
  const queuedCount = uploads.filter((upload) => upload.state === 'queued').length;

  const updateUpload = useCallback((id: string, patch: Partial<UploadRow>) => {
    setUploads((current) => current.map((row) => row.id === id ? { ...row, ...patch } : row));
  }, []);

  function releasePreview(id: string) {
    const previewUrl = previewUrls.current.get(id);
    if (!previewUrl) return;
    URL.revokeObjectURL(previewUrl);
    previewUrls.current.delete(id);
  }

  async function cancelIntent(intent: ProductMediaUploadIntent): Promise<void> {
    await api.POST('/api/v1/admin/catalog/products/{id}/media/upload-intents/{mediaId}/cancel', {
      params: { path: { id: productId, mediaId: intent.mediaId } },
    });
  }

  async function cancelPending(mediaId: string) {
    setBusy(true);
    await api.POST('/api/v1/admin/catalog/products/{id}/media/upload-intents/{mediaId}/cancel', {
      params: { path: { id: productId, mediaId } },
    }).catch(() => undefined);
    await loadMedia();
    setBusy(false);
  }

  async function completeIntent(intent: ProductMediaUploadIntent): Promise<{ item: ProductMediaItem } | { code: string }> {
    try {
      const result = await api.POST('/api/v1/admin/catalog/products/{id}/media/upload-intents/{mediaId}/complete', {
        params: { path: { id: productId, mediaId: intent.mediaId } },
      });
      if (result.error) return { code: result.error.code ?? 'MEDIA_FINALIZE_FAILED' };
      return { item: result.data.data };
    } catch {
      return { code: 'MEDIA_PROVIDER_UNAVAILABLE' };
    }
  }

  function sendFileToProvider(
    file: File,
    intent: ProductMediaUploadIntent,
    onProgress: (progress: number) => void,
  ): Promise<'uploaded' | 'rejected' | 'ambiguous'> {
    const form = new FormData();
    form.append('file', file);
    form.append('api_key', intent.apiKey);
    form.append('timestamp', String(intent.timestamp));
    form.append('signature', intent.signature);
    form.append('asset_folder', intent.assetFolder);
    form.append('public_id', intent.publicId);
    form.append('allowed_formats', intent.allowedFormats);
    form.append('overwrite', String(intent.overwrite));
    form.append('type', intent.uploadType);
    return new Promise((resolve, reject) => {
      const request = new XMLHttpRequest();
      request.open('POST', intent.uploadUrl);
      request.upload.addEventListener('progress', (event) => {
        if (event.lengthComputable && event.total > 0) onProgress(Math.min(99, Math.floor((event.loaded / event.total) * 99)));
      });
      request.addEventListener('error', () => reject(new Error('MEDIA_UPLOAD_NETWORK_ERROR')));
      request.addEventListener('abort', () => reject(new Error('MEDIA_UPLOAD_ABORTED')));
      request.addEventListener('load', () => {
        if (request.status < 200 || request.status >= 300) {
          resolve(request.status >= 500 || request.status === 409 ? 'ambiguous' : 'rejected');
          return;
        }
        let value: unknown = null;
        try { value = JSON.parse(request.responseText) as unknown; } catch { /* Verify provider metadata before deciding what happened. */ }
        resolve(typeof value === 'object' && value !== null && 'public_id' in value && value.public_id === intent.publicId
          ? 'uploaded'
          : 'ambiguous');
      });
      request.send(form);
    });
  }

  async function processUpload(row: UploadRow, initialIntent?: ProductMediaUploadIntent): Promise<void> {
    updateUpload(row.id, { state: 'uploading', message: undefined, progress: row.progress ?? 0 });
    setError('');
    let intent = initialIntent;
    let attempted = row.attempted ?? false;

    if (intent && attempted) {
      const verification = await completeIntent(intent);
      if ('item' in verification) {
        releasePreview(row.id);
        updateUpload(row.id, { state: 'complete', intent: undefined, attempted: false, progress: 100, previewUrl: undefined });
        await loadMedia();
        return;
      }
      if (verification.code === 'MEDIA_UPLOAD_EXPIRED' || verification.code === 'MEDIA_UPLOAD_NOT_ACTIVE') {
        intent = undefined;
        attempted = false;
        updateUpload(row.id, { intent: undefined, attempted: false });
      } else if (verification.code === 'MEDIA_UPLOAD_NOT_FOUND') {
        intent = undefined;
        attempted = false;
        updateUpload(row.id, { intent: undefined, attempted: false });
      } else if (verification.code === 'MEDIA_PROVIDER_ASSET_NOT_FOUND') {
        attempted = false;
        updateUpload(row.id, { attempted: false });
      } else {
        updateUpload(row.id, { state: 'failed', message: safeUploadMessage(verification.code), intent, attempted: true });
        return;
      }
    }

    if (!intent) {
      const mimeType = fileType(row.file.type);
      if (!mimeType || row.file.size < 1 || row.file.size > MAX_FILE_BYTES) {
        updateUpload(row.id, { state: 'failed', message: 'Chỉ nhận JPG, PNG hoặc WebP có dung lượng tối đa 10 MB.' });
        return;
      }
      let result;
      try {
        result = await api.POST('/api/v1/admin/catalog/products/{id}/media/upload-intents', {
          params: { path: { id: productId } },
          body: { mimeType, byteSize: row.file.size, variantId: targetVariantId || null },
        });
      } catch {
        updateUpload(row.id, { state: 'failed', message: 'API chưa phản hồi. Hãy thử lại.' });
        return;
      }
      if (result.error) {
        updateUpload(row.id, { state: 'failed', message: safeUploadMessage(result.error.code) });
        return;
      }
      intent = result.data.data;
      attempted = false;
      updateUpload(row.id, { intent, attempted });
    }

    if (!attempted) {
      try {
        const uploaded = await sendFileToProvider(row.file, intent, (progress) => updateUpload(row.id, { progress }));
        attempted = true;
        updateUpload(row.id, { intent, attempted });
        if (uploaded === 'rejected') {
          await cancelIntent(intent).catch(() => undefined);
          updateUpload(row.id, { state: 'failed', message: 'Cloudinary không nhận file. Kiểm tra định dạng rồi tải lại.' , intent: undefined, attempted: false });
          await loadMedia();
          return;
        }
        if (uploaded === 'ambiguous') {
          const verification = await completeIntent(intent);
          if ('item' in verification) {
            releasePreview(row.id);
            updateUpload(row.id, { state: 'complete', intent: undefined, attempted: false, progress: 100, previewUrl: undefined });
            await loadMedia();
            return;
          }
          updateUpload(row.id, { state: 'failed', message: safeUploadMessage(verification.code), intent, attempted: true });
          await loadMedia();
          return;
        }
      } catch {
        updateUpload(row.id, { state: 'failed', message: 'Không nhận được xác nhận từ media service. Hãy thử lại để kiểm tra trạng thái ảnh.', intent, attempted: true });
        return;
      }
    }

    const verification = await completeIntent(intent);
    if ('code' in verification) {
      updateUpload(row.id, { state: 'failed', message: safeUploadMessage(verification.code), intent, attempted: true });
      await loadMedia();
      return;
    }
    releasePreview(row.id);
    updateUpload(row.id, { state: 'complete', intent: undefined, attempted: false, progress: 100, previewUrl: undefined });
    await loadMedia();
  }

  function selectFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const rows = Array.from(files).map((file): UploadRow => {
      const id = crypto.randomUUID();
      const invalidType = !fileType(file.type);
      const invalidSize = file.size < 1 || file.size > MAX_FILE_BYTES;
      const message = invalidType || invalidSize
        ? 'Chỉ nhận JPG, PNG hoặc WebP có dung lượng tối đa 10 MB.'
        : undefined;
      const previewUrl = !message && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : undefined;
      if (previewUrl) previewUrls.current.set(id, previewUrl);
      return {
        id,
        file,
        state: message ? 'failed' : 'queued',
        progress: 0,
        retryable: !message,
        ...(message ? { message } : {}),
        ...(previewUrl ? { previewUrl } : {}),
      };
    });
    setUploads((current) => [...rows, ...current]);
  }

  function removeQueuedUpload(id: string) {
    releasePreview(id);
    setUploads((current) => current.filter((row) => row.id !== id));
  }

  async function uploadQueuedFiles() {
    if (maxUploadActive) return;
    setBusy(true);
    const queued = uploads.filter((row) => row.state === 'queued');
    for (const row of queued) await processUpload(row);
    setBusy(false);
  }

  async function saveGallery(mediaIds: string[]) {
    setBusy(true);
    setError('');
    let result;
    try {
      result = await api.PUT('/api/v1/admin/catalog/products/{id}/media/gallery', {
        params: { path: { id: productId } },
        body: { variantId: currentScope, mediaIds },
      });
    } catch {
      setBusy(false);
      setError('Không lưu được thứ tự gallery. Thử lại sau.');
      return;
    }
    setBusy(false);
    if (result.error) {
      setError(safeUploadMessage(result.error.code));
      return;
    }
    setMedia(result.data.data);
  }

  function moveMedia(sourceId: string, targetId: string) {
    if (!sourceId || sourceId === targetId || maxUploadActive) return;
    const ordered = [...gallery];
    const from = ordered.findIndex((item) => item.id === sourceId);
    const to = ordered.findIndex((item) => item.id === targetId);
    if (from < 0 || to < 0) return;
    const [moved] = ordered.splice(from, 1);
    if (!moved) return;
    ordered.splice(to, 0, moved);
    void saveGallery(ordered.map((item) => item.id));
  }

  function moveByButton(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= gallery.length || maxUploadActive) return;
    const ordered = [...gallery];
    const [moved] = ordered.splice(index, 1);
    if (!moved) return;
    ordered.splice(target, 0, moved);
    void saveGallery(ordered.map((item) => item.id));
  }

  function detachMedia(mediaId: string) {
    if (!window.confirm('Gỡ ảnh này khỏi gallery? Tệp lưu trên Cloudinary sẽ không bị xóa.')) return;
    void saveGallery(gallery.filter((entry) => entry.id !== mediaId).map((entry) => entry.id));
  }

  return <section aria-labelledby="product-media-heading" className="rounded-2xl border border-line bg-white p-5 sm:p-7">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-vivid-cobalt">Ảnh cửa hàng</p><h2 id="product-media-heading" className="mt-1 text-lg font-semibold">Thư viện ảnh sản phẩm</h2><p className="mt-1 text-xs leading-5 text-muted">Ảnh gallery dành cho marketing. Ảnh này không được gán vào artwork dùng cho sản xuất.</p></div>
      <button type="button" disabled={queuedCount === 0 || maxUploadActive} onClick={() => void uploadQueuedFiles()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-vivid-cobalt px-4 text-sm font-semibold text-white hover:bg-[#194BC8] disabled:cursor-not-allowed disabled:opacity-50">
        {busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}
        Tải lên {queuedCount > 0 ? `${queuedCount} ảnh đã chọn` : 'ảnh đã chọn'}
      </button>
    </div>
    <div
      role="group"
      aria-label="Thêm ảnh vào thư viện sản phẩm"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => { event.preventDefault(); if (!maxUploadActive) selectFiles(event.dataTransfer.files); }}
      className="mt-5 rounded-2xl border-2 border-dashed border-[#C8D6FB] bg-ice-white p-5 text-center sm:p-7"
    >
      <ImageIcon className="mx-auto h-8 w-8 text-vivid-cobalt" aria-hidden="true" />
      <p className="mt-2 text-sm font-semibold">Kéo ảnh vào đây để xem trước</p>
      <p className="mt-1 text-xs text-muted">JPG, PNG hoặc WebP · tối đa 10 MB mỗi ảnh</p>
      <label className={`mt-4 inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-semibold ${maxUploadActive ? 'pointer-events-none opacity-60' : ''}`}>
        <Upload className="h-4 w-4 text-vivid-cobalt" aria-hidden="true" />Chọn nhiều ảnh
        <input className="sr-only" type="file" accept={MIME_TYPES.join(',')} multiple disabled={maxUploadActive} onChange={(event) => { selectFiles(event.target.files); event.currentTarget.value = ''; }} />
      </label>
    </div>
    <div className="mt-5 grid gap-3 rounded-2xl border border-line bg-ice-white p-4 sm:grid-cols-[1fr_1.2fr] sm:items-end">
      <div><label htmlFor="media-gallery-target" className="mb-1.5 block text-xs font-semibold">Bộ sưu tập đang sửa</label><select id="media-gallery-target" value={targetVariantId} disabled={busy} onChange={(event) => setTargetVariantId(event.target.value)} className="min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm"><option value="">Ảnh chung của sản phẩm</option>{variants.map((variant) => <option key={variant.id} value={variant.id}>{variant.sku}</option>)}</select></div>
      {targetVariantId && availableProductMedia.length > 0 && <div><label htmlFor="media-picker" className="mb-1.5 block text-xs font-semibold">Thêm ảnh từ bộ sưu tập sản phẩm</label><div className="flex gap-2"><select id="media-picker" value={sourceMediaId} onChange={(event) => setSourceMediaId(event.target.value)} className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-white px-3 text-sm"><option value="">Chọn ảnh có sẵn</option>{availableProductMedia.map((item) => <option key={item.id} value={item.id}>Ảnh {item.sortOrder + 1} · {item.mimeType}</option>)}</select><button type="button" disabled={!sourceMediaId || maxUploadActive} onClick={() => { void saveGallery([...gallery.map((item) => item.id), sourceMediaId]); setSourceMediaId(''); }} className="min-h-11 rounded-xl border border-line bg-white px-3 text-sm font-semibold disabled:opacity-50">Thêm</button></div></div>}
    </div>

    {error && <p role="alert" className="mt-4 rounded-xl border border-[#F0C4B7] bg-[#FFF4F0] p-3 text-sm text-[#8F3220]">{error}</p>}
    {hasPendingUpload && <div role="status" className="mt-4 rounded-xl border border-[#D9E4FF] bg-[#F5F8FF] p-3 text-sm text-deep-ink/75"><p>Đang chờ xác minh ảnh. Nếu trang đã tải lại, hãy hủy lượt cũ trước khi bắt đầu lượt mới.</p><ul className="mt-2 space-y-2">{media.filter((item) => item.status === 'UPLOADING').map((item) => <li key={`${item.id}-${item.variantId ?? 'product'}`} className="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-2"><span className="text-xs">Ảnh chờ xác minh{item.variantId ? ` · ${variants.find((variant) => variant.id === item.variantId)?.sku ?? 'biến thể'}` : ''}</span><button type="button" disabled={busy} onClick={() => void cancelPending(item.id)} className="min-h-8 shrink-0 rounded-lg border border-line px-2 text-xs font-semibold disabled:opacity-50">Hủy lượt tải</button></li>)}</ul></div>}

    {uploads.length > 0 && <ul aria-label="Trạng thái tải ảnh" className="mt-4 space-y-2">{uploads.map((row) => <li key={row.id} className="flex flex-col gap-3 rounded-xl border border-line p-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        {row.previewUrl && <Image src={row.previewUrl} alt={`Xem trước ${row.file.name}`} width={64} height={64} unoptimized className="h-16 w-16 shrink-0 rounded-lg border border-line object-cover" />}
        <div className="min-w-0"><p className="truncate text-sm font-medium">{row.file.name}</p><p className="mt-0.5 text-[11px] text-muted">{formatBytes(row.file.size)} · {row.file.type || 'không rõ định dạng'} · {row.state === 'queued' ? 'Sẵn sàng tải' : row.state === 'uploading' ? `Đang tải và xác minh · ${row.progress ?? 0}%` : row.state === 'complete' ? 'Đã xác minh' : row.message}</p>
          {row.state === 'uploading' && <div role="progressbar" aria-label={`Tiến trình tải ${row.file.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={row.progress ?? 0} className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#E2E8F5]"><div className="h-full rounded-full bg-vivid-cobalt transition-[width]" style={{ width: `${row.progress ?? 0}%` }} /></div>}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {row.state === 'queued' && <button type="button" onClick={() => removeQueuedUpload(row.id)} className="min-h-9 rounded-lg border border-line px-3 text-xs font-semibold">Bỏ file</button>}
        {row.state === 'uploading' && <LoaderCircle className="h-4 w-4 animate-spin text-vivid-cobalt" aria-label="Đang tải" />}
        {row.state === 'failed' && row.retryable !== false && <button type="button" disabled={busy || hasPendingUpload} onClick={() => { setBusy(true); void processUpload(row, row.intent).finally(() => setBusy(false)); }} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-3 text-xs font-semibold disabled:opacity-50"><RotateCw className="h-3.5 w-3.5" aria-hidden="true" />Thử lại</button>}
        {row.state === 'failed' && row.retryable === false && <button type="button" onClick={() => removeQueuedUpload(row.id)} className="min-h-9 rounded-lg border border-line px-3 text-xs font-semibold">Bỏ file</button>}
        {row.state === 'complete' && <span className="text-xs font-semibold text-[#17643A]">Hoàn tất</span>}
      </div>
    </li>)}</ul>}

    {loading ? <div role="status" aria-label="Đang tải thư viện ảnh" className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{Array.from({ length: 4 }, (_, index) => <div key={index} className="aspect-square animate-pulse rounded-2xl bg-[#E9EEF8]" />)}</div> : gallery.length === 0 ? <div className="mt-5 rounded-2xl border border-dashed border-line bg-ice-white px-5 py-12 text-center"><span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-white text-vivid-cobalt"><ImageIcon className="h-6 w-6" aria-hidden="true" /></span><h3 className="mt-3 text-sm font-semibold">Chưa có ảnh trong bộ sưu tập này</h3><p className="mt-1 text-xs text-muted">Tải ảnh JPG, PNG hoặc WebP tối đa 10 MB. Ảnh tối đa mỗi sản phẩm được kiểm tra lại ở backend.</p></div> : <ul aria-label="Ảnh gallery, ảnh đầu tiên là ảnh chính" className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{gallery.map((item, index) => <li key={item.id} draggable={!maxUploadActive} onDragStart={() => setDragId(item.id)} onDragOver={(event) => event.preventDefault()} onDrop={() => { if (dragId) moveMedia(dragId, item.id); setDragId(null); }} className="group overflow-hidden rounded-2xl border border-line bg-white">
      <div className="relative aspect-square bg-ice-white">{item.thumbnailUrl ? <Image src={item.thumbnailUrl} alt={`Ảnh sản phẩm ${index + 1}`} fill sizes="(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 220px" className="object-cover" /> : <div className="grid h-full place-items-center text-muted"><ImageIcon className="h-8 w-8" aria-hidden="true" /></div>}
        {item.isPrimary && <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-bold text-vivid-cobalt"><Star className="h-3 w-3 fill-current" aria-hidden="true" />Ảnh chính</span>}
        {item.thumbnailUrl && <button type="button" aria-label={`Phóng to ảnh ${index + 1}`} onClick={() => setLightbox(item)} className="absolute bottom-2 right-2 grid h-9 w-9 place-items-center rounded-full bg-white/95 text-deep-ink shadow-sm"><Maximize2 className="h-4 w-4" aria-hidden="true" /></button>}
      </div>
      <div className="p-3"><p className="truncate text-xs font-semibold">{item.mimeType}</p><p className="mt-1 text-[10px] text-muted">{formatBytes(item.byteSize)}{item.widthPx && item.heightPx ? ` · ${item.widthPx} × ${item.heightPx}` : ''}</p><div className="mt-3 flex flex-wrap items-center gap-1.5">
        {!item.isPrimary && <button type="button" disabled={maxUploadActive} onClick={() => void saveGallery([item.id, ...gallery.filter((entry) => entry.id !== item.id).map((entry) => entry.id)])} className="min-h-8 rounded-lg border border-line px-2 text-[10px] font-semibold disabled:opacity-50">Đặt ảnh chính</button>}
        <button type="button" aria-label={`Chuyển ảnh ${index + 1} lên`} disabled={index === 0 || maxUploadActive} onClick={() => moveByButton(index, -1)} className="grid h-8 w-8 place-items-center rounded-lg border border-line disabled:opacity-40"><ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /></button>
        <button type="button" aria-label={`Chuyển ảnh ${index + 1} xuống`} disabled={index === gallery.length - 1 || maxUploadActive} onClick={() => moveByButton(index, 1)} className="grid h-8 w-8 place-items-center rounded-lg border border-line disabled:opacity-40"><ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /></button>
        <button type="button" disabled={maxUploadActive} onClick={() => detachMedia(item.id)} className="ml-auto grid h-8 w-8 place-items-center rounded-lg border border-[#F0C4B7] text-[#A23D2A] disabled:opacity-40" aria-label={`Gỡ ảnh ${index + 1} khỏi bộ sưu tập`}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></button>
      </div></div>
    </li>)}</ul>}

    {lightbox?.url && <div role="dialog" aria-modal="true" aria-label="Xem ảnh sản phẩm" className="fixed inset-0 z-50 grid place-items-center bg-deep-ink/80 p-4" onClick={() => setLightbox(null)}><div className="relative h-[min(82vh,48rem)] w-full max-w-5xl" onClick={(event) => event.stopPropagation()}><Image src={lightbox.url} alt="Ảnh sản phẩm phóng to" fill sizes="100vw" className="object-contain" /><button type="button" aria-label="Đóng ảnh phóng to" onClick={() => setLightbox(null)} className="absolute right-2 top-2 grid h-10 w-10 place-items-center rounded-full bg-white text-deep-ink"><X className="h-5 w-5" aria-hidden="true" /></button></div></div>}
  </section>;
}
