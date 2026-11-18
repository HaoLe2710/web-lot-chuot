import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProductMediaItem, ProductMediaUploadIntent } from '@pod/global';

const apiMock = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn() }));
vi.mock('@/lib/api', () => ({ api: apiMock }));
vi.mock('next/image', () => ({
  default: (props: Record<string, unknown>) => {
    const imageProps = { ...props };
    delete imageProps.fill;
    delete imageProps.priority;
    delete imageProps.sizes;
    delete imageProps.unoptimized;
    return <img {...imageProps as React.ImgHTMLAttributes<HTMLImageElement>} />;
  },
}));

import { ProductMediaManager } from './product-media-manager';

const mediaItem: ProductMediaItem = {
  id: 'med_e2e_test_image',
  variantId: null,
  mimeType: 'image/jpeg',
  byteSize: 2048,
  widthPx: 640,
  heightPx: 480,
  sortOrder: 0,
  isPrimary: true,
  status: 'READY',
  url: 'https://res.cloudinary.com/test/image/upload/image.jpg',
  thumbnailUrl: 'https://res.cloudinary.com/test/image/upload/thumb.jpg',
};

const uploadIntent: ProductMediaUploadIntent = {
  mediaId: 'med_upload_test',
  uploadUrl: 'https://api.cloudinary.com/v1_1/test/image/upload',
  cloudName: 'test',
  apiKey: 'public-test-key',
  timestamp: 1_800_000_000,
  signature: 'test-signature',
  assetFolder: 'test-upload-folder',
  publicId: 'test-public-id',
  allowedFormats: 'jpg,jpeg,png,webp',
  uploadType: 'upload',
  overwrite: false,
  expiresAt: '2026-11-18T00:00:00.000Z',
};

class FakeXhr {
  uploadListeners = new Map<string, (event: ProgressEvent) => void>();
  upload = { addEventListener: (name: string, listener: (event: ProgressEvent) => void) => this.uploadListeners.set(name, listener) };
  status = 0;
  responseText = '';
  sentBody: unknown;
  listeners = new Map<string, (event: Event) => void>();
  open = vi.fn();
  send = vi.fn((body: unknown) => { this.sentBody = body; });

  addEventListener(name: string, listener: (event: Event) => void) {
    this.listeners.set(name, listener);
  }

  emit(name: string, event: Event = new Event(name)) {
    this.listeners.get(name)?.(event);
  }
}

describe('ProductMediaManager', () => {
  beforeEach(() => {
    apiMock.GET.mockReset();
    apiMock.POST.mockReset();
    apiMock.PUT.mockReset();
    apiMock.GET.mockResolvedValue({ data: { data: [] } });
    apiMock.POST.mockImplementation(async (path: string) => path.endsWith('/complete')
      ? { data: { data: mediaItem } }
      : { data: { data: uploadIntent } });
    apiMock.PUT.mockResolvedValue({ data: { data: [mediaItem] } });
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:product-image-preview') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.stubGlobal('confirm', vi.fn(() => true));
  });

  afterEach(() => cleanup());

  it('previews files before upload and reports per-file upload progress', async () => {
    class TestXhr extends FakeXhr {
      static instance: TestXhr | undefined;

      constructor() {
        super();
        TestXhr.instance = this;
      }
    }
    vi.stubGlobal('XMLHttpRequest', TestXhr);
    const { container } = render(<ProductMediaManager productId="prd_test" variants={[]} />);

    const file = new File(['jpeg-bytes'], 'product.jpg', { type: 'image/jpeg' });
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
    expect(await screen.findByAltText('Xem trước product.jpg')).toBeTruthy();
    expect(screen.getByText(/Sẵn sàng tải/)).toBeTruthy();
    expect(apiMock.POST).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Tải lên 1 ảnh đã chọn' }));
    await waitFor(() => expect(TestXhr.instance?.send).toHaveBeenCalledTimes(1));
    const request = TestXhr.instance;
    expect(request).toBeTruthy();
    act(() => request?.uploadListeners.get('progress')?.({ lengthComputable: true, loaded: 40, total: 100 } as ProgressEvent));
    expect(screen.getByRole('progressbar', { name: 'Tiến trình tải product.jpg' }).getAttribute('aria-valuenow')).toBe('39');

    request!.status = 200;
    request!.responseText = JSON.stringify({ public_id: uploadIntent.publicId });
    await act(async () => request!.emit('load'));
    expect(await screen.findByText('Hoàn tất')).toBeTruthy();
    expect(apiMock.POST).toHaveBeenCalledTimes(2);
    if (!(request!.sentBody instanceof FormData)) throw new Error('Expected upload request body to be FormData.');
    expect(request!.sentBody.get('asset_folder')).toBe(uploadIntent.assetFolder);
    expect(request!.sentBody.get('public_id')).toBe(uploadIntent.publicId);
    expect(request!.sentBody.get('type')).toBe(uploadIntent.uploadType);
    expect(request!.sentBody.get('overwrite')).toBe(String(uploadIntent.overwrite));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:product-image-preview');
  });

  it('retries a rejected provider upload with a fresh signed intent and keeps errors generic', async () => {
    class TestXhr extends FakeXhr {
      static instances: TestXhr[] = [];

      constructor() {
        super();
        TestXhr.instances.push(this);
      }
    }
    vi.stubGlobal('XMLHttpRequest', TestXhr);
    const { container } = render(<ProductMediaManager productId="prd_test" variants={[]} />);
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(['jpeg'], 'retry.jpg', { type: 'image/jpeg' })] } });
    fireEvent.click(screen.getByRole('button', { name: 'Tải lên 1 ảnh đã chọn' }));
    await waitFor(() => expect(TestXhr.instances).toHaveLength(1));
    TestXhr.instances[0]!.status = 400;
    await act(async () => TestXhr.instances[0]!.emit('load'));
    expect(await screen.findByText(/Cloudinary không nhận file\. Kiểm tra định dạng rồi tải lại\./)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => expect(TestXhr.instances).toHaveLength(2));
    TestXhr.instances[1]!.status = 200;
    TestXhr.instances[1]!.responseText = JSON.stringify({ public_id: uploadIntent.publicId });
    await act(async () => TestXhr.instances[1]!.emit('load'));

    expect(await screen.findByText('Hoàn tất')).toBeTruthy();
    expect(apiMock.POST.mock.calls.filter(([path]) => path.endsWith('/upload-intents'))).toHaveLength(2);
  });

  it('supports primary selection, keyboard reorder controls and detach through the gallery contract', async () => {
    const second: ProductMediaItem = { ...mediaItem, id: 'med_second_image', isPrimary: false, sortOrder: 1 };
    apiMock.GET.mockResolvedValue({ data: { data: [mediaItem, second] } });
    apiMock.PUT.mockResolvedValue({ data: { data: [mediaItem, second] } });
    render(<ProductMediaManager productId="prd_test" variants={[]} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Đặt ảnh chính' }));
    await waitFor(() => expect(apiMock.PUT).toHaveBeenCalled());
    expect(apiMock.PUT.mock.calls.at(-1)?.[1]).toMatchObject({ body: { variantId: null, mediaIds: ['med_second_image', mediaItem.id] } });

    fireEvent.click(screen.getByRole('button', { name: 'Chuyển ảnh 2 lên' }));
    await waitFor(() => expect(apiMock.PUT.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(apiMock.PUT.mock.calls.at(-1)?.[1]).toMatchObject({ body: { mediaIds: ['med_second_image', mediaItem.id] } });
    fireEvent.click(screen.getByRole('button', { name: 'Gỡ ảnh 1 khỏi bộ sưu tập' }));
    await waitFor(() => expect(apiMock.PUT.mock.calls.at(-1)?.[1]).toMatchObject({ body: { mediaIds: ['med_second_image'] } }));
  });

  it('shows a variant gallery and can reuse a ready product image within that variant', async () => {
    const variantImage: ProductMediaItem = {
      ...mediaItem,
      id: 'med_variant_image',
      variantId: 'var_test',
      isPrimary: true,
      url: 'https://res.cloudinary.com/test/image/upload/variant.jpg',
      thumbnailUrl: 'https://res.cloudinary.com/test/image/upload/variant-thumb.jpg',
    };
    apiMock.GET.mockResolvedValue({ data: { data: [mediaItem, variantImage] } });
    render(<ProductMediaManager productId="prd_test" variants={[{ id: 'var_test', sku: 'MAT-LARGE' }]} />);

    fireEvent.change(await screen.findByLabelText('Bộ sưu tập đang sửa'), { target: { value: 'var_test' } });
    expect(await screen.findByRole('img', { name: 'Ảnh sản phẩm 1' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Thêm ảnh từ bộ sưu tập sản phẩm'), { target: { value: mediaItem.id } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm' }));

    await waitFor(() => expect(apiMock.PUT).toHaveBeenCalledWith('/api/v1/admin/catalog/products/{id}/media/gallery', expect.objectContaining({
      body: { variantId: 'var_test', mediaIds: [variantImage.id, mediaItem.id] },
    })));
  });

  it('shows a safe Vietnamese validation message for unsupported files', async () => {
    const { container } = render(<ProductMediaManager productId="prd_test" variants={[]} />);
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(['svg'], 'vector.svg', { type: 'image/svg+xml' })] } });
    expect(await screen.findByText(/Chỉ nhận JPG, PNG hoặc WebP có dung lượng tối đa 10 MB/)).toBeTruthy();
    expect(apiMock.POST).not.toHaveBeenCalled();
  });
});
