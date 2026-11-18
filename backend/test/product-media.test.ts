import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import type { StorageAsset, StoragePort } from '../core/contracts/storage.js';
import type { CatalogMediaEntry, CatalogStore, CatalogUnitOfWork, MediaAssetRow, NewMediaAsset, ProductRow, ProductVariantRow } from '../core/repositories/catalog-store.js';
import type { IdentityService } from '../identity/identity-service.js';
import { DomainError } from '../core/shared/domain-error.js';
import { MediaPathResolver } from '../core/shared/media-path-resolver.js';
import { ProductMediaService, PRODUCT_MEDIA_MAX_FILE_BYTES, PRODUCT_MEDIA_UPLOAD_TTL_MS } from '../ecommerce/catalog/product-media-service.js';
import { ProductCatalogService } from '../ecommerce/catalog/product-service.js';
import { createCloudinaryStorage } from '../core/infrastructure/storage/cloudinary-storage.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const productId = 'prd_media_test';
const variantId = 'var_media_test';
const ownerUserId = 'usr_media_test';
const mediaPaths = new MediaPathResolver(loadConfig({ NODE_ENV: 'test' }).mediaPathConfiguration);

interface MediaReference {
  productId: string;
  variantId: string | null;
  mediaId: string;
  sortOrder: number;
  isPrimary: boolean;
}

function fakeStore() {
  const assets = new Map<string, MediaAssetRow>();
  let references: MediaReference[] = [];
  const product = { id: productId, status: 'DRAFT' } as ProductRow;
  const variant = { id: variantId, productId } as ProductVariantRow;

  function entries(id: string): Array<{
    id: string; variantId: string | null; mimeType: string; widthPx: number | null;
    heightPx: number | null; sortOrder: number; isPrimary: boolean; storageKey: string;
    provider: string; visibility: string; status: string; byteSize: bigint;
    ownerUserId: string | null; createdAt: Date;
  }> {
    return references.filter((reference) => reference.productId === id)
      .flatMap((reference) => {
        const asset = assets.get(reference.mediaId);
        return asset ? [{
          id: asset.id,
          variantId: reference.variantId,
          mimeType: asset.mimeType,
          widthPx: asset.widthPx,
          heightPx: asset.heightPx,
          sortOrder: reference.sortOrder,
          isPrimary: reference.isPrimary,
          storageKey: asset.storageKey,
          provider: asset.provider,
          visibility: asset.visibility,
          status: asset.status,
          byteSize: asset.byteSize,
          ownerUserId: asset.ownerUserId,
          createdAt: asset.createdAt,
        }] : [];
      });
  }

  function pendingAssets(id: string, legacyStorageKeyPrefix: string): MediaAssetRow[] {
    return [...assets.values()].filter((asset) =>
      asset.status === 'UPLOADING' &&
      asset.provider === 'cloudinary' &&
      asset.kind === 'PRODUCT' &&
      (
        (asset.mediaPurpose === 'designed' && asset.targetProductId === id) ||
        (asset.mediaPurpose === null && asset.targetProductId === null && asset.targetVariantId === null &&
          asset.assetFolder === null && asset.storageKey.startsWith(legacyStorageKeyPrefix))
      ),
    );
  }

  const methods = {
    transaction: async <T>(work: (store: CatalogStore) => Promise<T>) => work(methods as unknown as CatalogStore),
    getProduct: vi.fn(async (id: string) => id === productId ? product : null),
    lockProductMedia: vi.fn(async (id: string) => id === productId ? product : null),
    getVariant: vi.fn(async (pId: string, vId: string) => pId === productId && vId === variantId ? variant : null),
    countProductMedia: vi.fn(async (id: string, legacyStorageKeyPrefix: string) => new Set([
      ...references.filter((row) => row.productId === id).map((row) => row.mediaId),
      ...pendingAssets(id, legacyStorageKeyPrefix).map((row) => row.id),
    ]).size),
    listPendingProductMedia: vi.fn(async (id: string, legacyStorageKeyPrefix: string) => pendingAssets(id, legacyStorageKeyPrefix)),
    getMediaAsset: vi.fn(async (id: string) => assets.get(id) ?? null),
    createMediaAsset: vi.fn(async (input: NewMediaAsset) => {
      const row = {
        ...input,
        sha256: null,
        widthPx: null,
        heightPx: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as MediaAssetRow;
      assets.set(row.id, row);
      return row;
    }),
    listProductMedia: vi.fn(async (id: string) => entries(id)),
    getProductMedia: vi.fn(async (id: string, vId?: string | null) => entries(id).filter((entry) => vId === undefined || entry.variantId === vId)),
    reserveProductMedia: vi.fn(async (pId: string, vId: string | null, mediaId: string) => {
      references.push({ productId: pId, variantId: vId, mediaId, sortOrder: references.filter((row) => row.productId === pId && row.variantId === vId).length, isPrimary: false });
    }),
    removeProductMedia: vi.fn(async (pId: string, mediaId: string) => { references = references.filter((row) => row.productId !== pId || row.mediaId !== mediaId); }),
    updateMediaAssetReady: vi.fn(async (id: string, data: { mimeType: string; byteSize: bigint; widthPx: number; heightPx: number }) => {
      const current = assets.get(id);
      if (!current) return null;
      const ready = { ...current, ...data, visibility: 'PUBLIC', kind: 'PRODUCT', status: 'READY', updatedAt: new Date() } as MediaAssetRow;
      assets.set(id, ready);
      return ready;
    }),
    updateMediaAssetStatus: vi.fn(async (id: string, status: string) => {
      const current = assets.get(id);
      if (current) assets.set(id, { ...current, status });
    }),
    ensureProductMediaPrimary: vi.fn(async (pId: string, vId: string | null, mediaId: string) => {
      const rows = references.filter((row) => row.productId === pId && row.variantId === vId);
      if (rows.some((row) => row.isPrimary && assets.get(row.mediaId)?.status === 'READY')) return;
      for (const row of rows) row.isPrimary = row.mediaId === mediaId;
    }),
    replaceProductMediaGallery: vi.fn(async (pId: string, vId: string | null, mediaIds: string[]) => {
      references = references.filter((row) => row.productId !== pId || row.variantId !== vId);
      mediaIds.forEach((mediaId, index) => references.push({ productId: pId, variantId: vId, mediaId, sortOrder: index, isPrimary: index === 0 }));
    }),
    listMediaAssetsForProduct: vi.fn(async (pId: string, mediaIds: string[]) => [...new Set(references.filter((row) => row.productId === pId && mediaIds.includes(row.mediaId)).map((row) => row.mediaId))].flatMap((id) => assets.get(id) ?? [])),
  };

  return { store: methods as unknown as CatalogUnitOfWork, assets, references: () => references };
}

function mediaService(
  store: CatalogUnitOfWork,
  storage?: StoragePort,
  maxPerProduct = 20,
  now: () => Date = () => new Date(),
): ProductMediaService {
  return new ProductMediaService(store, mediaPaths, storage, maxPerProduct, now, 'dev');
}

function fakeStorage() {
  const foldersByStorageKey = new Map<string, string>();
  let metadata: StorageAsset = {
    provider: 'cloudinary',
    storageKey: '',
    resourceType: 'image',
    contentType: 'image/jpeg',
    byteSize: 128_000,
    widthPx: 640,
    heightPx: 480,
    accessType: 'upload',
    createdAt: new Date(),
  };
  const storage: StoragePort = {
    upload: vi.fn(),
    getMetadata: vi.fn(async (storageKey: string) => {
      const assetFolder = foldersByStorageKey.get(storageKey);
      return {
        ...metadata,
        storageKey,
        ...(metadata.assetFolder === undefined && assetFolder !== undefined ? { assetFolder } : {}),
      };
    }),
    delete: vi.fn(),
    getAccessUrl: vi.fn(() => 'https://res.cloudinary.com/test/image/upload/sample.jpg'),
    createDirectUpload: vi.fn(({ storageKey, assetFolder, visibility }) => {
      foldersByStorageKey.set(storageKey, assetFolder);
      return {
        cloudName: 'test-cloud',
        apiKey: 'public-api-key',
        uploadUrl: 'https://api.cloudinary.com/v1_1/test-cloud/image/upload',
        timestamp: Math.floor(Date.now() / 1000),
        signature: 'short-lived-signature',
        assetFolder,
        publicId: storageKey,
        allowedFormats: 'jpg,jpeg,png,webp',
        uploadType: visibility === 'private' ? 'authenticated' as const : 'upload' as const,
        overwrite: false as const,
      };
    }),
    getProductImageUrl: vi.fn((storageKey: string, rendition: string) => `https://res.cloudinary.com/test/image/upload/${rendition}/${storageKey}.jpg`),
  };
  return { storage, setMetadata: (value: StorageAsset) => { metadata = value; } };
}

function identity(): IdentityService {
  const requirePermission = vi.fn(async (token: string | undefined, permission: string) => {
    if (!token) throw new DomainError(401, 'UNAUTHORIZED', 'Unauthorized', 'Authentication is required.');
    if (token === 'read-only' && permission !== 'catalog:read') throw new DomainError(403, 'FORBIDDEN', 'Forbidden', 'Permission is required.');
    if (token !== 'read-only' && token !== 'admin-token') throw new DomainError(401, 'UNAUTHORIZED', 'Unauthorized', 'Authentication is required.');
    return { user: { id: ownerUserId, email: 'admin@example.test', displayName: null }, permissions: ['catalog:read', 'catalog:update'] };
  });
  return {
    requirePermission,
    authenticate: vi.fn(async () => ({ user: { id: ownerUserId, email: 'admin@example.test', displayName: null }, permissions: ['catalog:read', 'catalog:update'] })),
    login: vi.fn(), refresh: vi.fn(), logout: vi.fn(), bootstrapAdmin: vi.fn(), seedCatalogPermissions: vi.fn(),
  } as unknown as IdentityService;
}

describe('product media management', () => {
  it('signs every fixed upload parameter and sends Dynamic Folder and public ID separately', () => {
    const secret = 'cloudinary-test-secret-only';
    const storage = createCloudinaryStorage({ cloudName: 'test-cloud', apiKey: '123456789', apiSecret: secret });
    const assetFolder = `pod-commerce/dev/designed/products/${productId}`;
    const storageKey = `${assetFolder}/med_123456789ABCDEFGH`;
    const intent = storage.createDirectUpload({ storageKey, assetFolder, visibility: 'public', allowedFormats: 'jpg,jpeg,png,webp', overwrite: false });
    const canonical = `allowed_formats=jpg,jpeg,png,webp&asset_folder=${assetFolder}&overwrite=false&public_id=${storageKey}&timestamp=${intent.timestamp}&type=upload${secret}`;
    const expected = createHash('sha1').update(canonical).digest('hex');
    expect(intent.signature).toBe(expected);
    expect(intent.uploadUrl).toBe('https://api.cloudinary.com/v1_1/test-cloud/image/upload');
    expect(intent.assetFolder).toBe(assetFolder);
    expect(intent.publicId).toBe(storageKey);
    expect(intent.uploadType).toBe('upload');
    expect(intent.overwrite).toBe(false);
    expect(storage.getProductImageUrl(storageKey, 'thumbnail')).toContain('c_fill');
    expect(storage.getProductImageUrl(storageKey, 'display')).toContain('c_limit');
  });

  it('creates a constrained signed intent and finalizes only provider-verified image metadata', async () => {
    const fake = fakeStore();
    const provider = fakeStorage();
    const media = mediaService(fake.store, provider.storage);
    const intent = await media.createUploadIntent({ productId, variantId, ownerUserId, mimeType: 'image/jpeg', byteSize: 1024 });
    expect(intent.assetFolder).toBe(`pod-commerce/dev/designed/products/${productId}`);
    expect(intent.publicId).toBe(`${intent.assetFolder}/${intent.mediaId}`);
    expect(intent.allowedFormats).toBe('jpg,jpeg,png,webp');
    expect(intent.signature).toBe('short-lived-signature');
    expect(fake.assets.get(intent.mediaId)).toMatchObject({
      mediaPurpose: 'designed',
      targetProductId: productId,
      targetVariantId: variantId,
      assetFolder: intent.assetFolder,
    });
    expect(fake.references()).toHaveLength(0);
    await expect(media.list(productId)).resolves.toMatchObject([{ id: intent.mediaId, status: 'UPLOADING', variantId }]);

    const ready = await media.completeUpload({ productId, mediaId: intent.mediaId, ownerUserId });
    expect(ready).toMatchObject({ id: intent.mediaId, variantId, status: 'READY', mimeType: 'image/jpeg', widthPx: 640, heightPx: 480, isPrimary: true });
    expect(ready.url).toContain('display');
    expect(fake.assets.get(intent.mediaId)?.status).toBe('READY');
    expect(fake.references()).toHaveLength(1);
    expect(fake.references()[0]?.variantId).toBe(variantId);
    expect(provider.storage.getMetadata).toHaveBeenCalledWith(intent.publicId, 'public');
  });

  it('finishes an in-flight legacy intent without moving its Cloudinary key or losing its Variant', async () => {
    const fake = fakeStore();
    const provider = fakeStorage();
    const mediaId = 'med_legacy_upload';
    const storageKey = `pod-commerce/dev/product-media/${productId}/variant/${variantId}/${mediaId}`;
    fake.assets.set(mediaId, {
      id: mediaId,
      provider: 'cloudinary',
      storageKey,
      assetFolder: null,
      mediaPurpose: null,
      targetProductId: null,
      targetVariantId: null,
      kind: 'PRODUCT',
      visibility: 'PUBLIC',
      status: 'UPLOADING',
      mimeType: 'image/jpeg',
      byteSize: 128_000n,
      widthPx: null,
      heightPx: null,
      ownerUserId,
      sha256: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const changedConfiguration = structuredClone(loadConfig({ NODE_ENV: 'test' }).mediaPathConfiguration);
    changedConfiguration.purposes.designed.folderTemplate = 'designed/v2/products/{productId}';
    const changedPaths = new MediaPathResolver(changedConfiguration);
    const media = new ProductMediaService(fake.store, changedPaths, provider.storage, 20, undefined, 'dev');

    await expect(media.list(productId)).resolves.toMatchObject([{ id: mediaId, status: 'UPLOADING', variantId }]);
    const ready = await media.completeUpload({ productId, mediaId, ownerUserId });
    expect(ready).toMatchObject({ id: mediaId, status: 'READY', variantId });
    expect(fake.assets.get(mediaId)?.storageKey).toBe(storageKey);
    expect(fake.references()).toMatchObject([{ mediaId, variantId }]);
    expect(provider.storage.getMetadata).toHaveBeenCalledWith(storageKey, 'public');
  });

  it('does not attach pending uploads and counts them against the product gallery cap', async () => {
    const fake = fakeStore();
    const provider = fakeStorage();
    const media = mediaService(fake.store, provider.storage, 1);
    const pending = await media.createUploadIntent({ productId, variantId: null, ownerUserId, mimeType: 'image/jpeg', byteSize: 10 });

    expect(fake.references()).toHaveLength(0);
    await expect(media.replaceGallery({ productId, variantId: null, mediaIds: [] }))
      .rejects.toMatchObject({ status: 409, code: 'MEDIA_UPLOAD_IN_PROGRESS' });
    await expect(media.createUploadIntent({ productId, variantId: variantId, ownerUserId, mimeType: 'image/jpeg', byteSize: 10 }))
      .rejects.toMatchObject({ status: 409, code: 'PRODUCT_MEDIA_LIMIT_REACHED' });

    await media.completeUpload({ productId, mediaId: pending.mediaId, ownerUserId });
    expect(fake.references()).toHaveLength(1);
    expect(fake.references()[0]?.mediaId).toBe(pending.mediaId);
  });

  it('cancels only active intents and leaves the Cloudinary object untouched', async () => {
    const fake = fakeStore();
    const provider = fakeStorage();
    const media = mediaService(fake.store, provider.storage);
    const intent = await media.createUploadIntent({ productId, variantId: null, ownerUserId, mimeType: 'image/jpeg', byteSize: 10 });

    await media.cancelUpload({ productId, mediaId: intent.mediaId, ownerUserId });
    expect(fake.assets.get(intent.mediaId)?.status).toBe('FAILED');
    expect(fake.references()).toHaveLength(0);
    expect(provider.storage.delete).not.toHaveBeenCalled();
    await expect(media.cancelUpload({ productId, mediaId: intent.mediaId, ownerUserId }))
      .rejects.toMatchObject({ status: 409, code: 'MEDIA_UPLOAD_NOT_ACTIVE' });
  });

  it('rejects missing provider configuration, invalid declared file constraints and foreign owners', async () => {
    const fake = fakeStore();
    const noProvider = mediaService(fake.store);
    await expect(noProvider.createUploadIntent({ productId, variantId: null, ownerUserId, mimeType: 'image/jpeg', byteSize: 2 }))
      .rejects.toMatchObject({ status: 503, code: 'MEDIA_PROVIDER_NOT_CONFIGURED' });

    const provider = fakeStorage();
    const media = mediaService(fake.store, provider.storage);
    await expect(media.createUploadIntent({ productId, variantId: null, ownerUserId, mimeType: 'image/svg+xml', byteSize: 20 }))
      .rejects.toMatchObject({ status: 422, code: 'INVALID_PRODUCT_MEDIA_UPLOAD' });
    await expect(media.createUploadIntent({ productId, variantId: null, ownerUserId, mimeType: 'image/jpeg', byteSize: PRODUCT_MEDIA_MAX_FILE_BYTES + 1 }))
      .rejects.toMatchObject({ status: 422, code: 'INVALID_PRODUCT_MEDIA_UPLOAD' });
    await expect(media.createUploadIntent({ productId, variantId: 'var_other_product', ownerUserId, mimeType: 'image/jpeg', byteSize: 10 }))
      .rejects.toMatchObject({ status: 404, code: 'PRODUCT_VARIANT_NOT_FOUND' });

    const intent = await media.createUploadIntent({ productId, variantId: null, ownerUserId, mimeType: 'image/jpeg', byteSize: 10 });
    await expect(media.completeUpload({ productId, mediaId: intent.mediaId, ownerUserId: 'usr_other' }))
      .rejects.toMatchObject({ status: 404, code: 'MEDIA_UPLOAD_NOT_FOUND' });
  });

  it('uses the configured per-product media cap and validates its environment value', () => {
    expect(loadConfig({ NODE_ENV: 'test' }).productMediaMaxPerProduct).toBe(20);
    expect(loadConfig({ NODE_ENV: 'test', PRODUCT_MEDIA_MAX_PER_PRODUCT: '7' }).productMediaMaxPerProduct).toBe(7);
    expect(() => loadConfig({ NODE_ENV: 'test', PRODUCT_MEDIA_MAX_PER_PRODUCT: '0' })).toThrow('PRODUCT_MEDIA_MAX_PER_PRODUCT');
    expect(loadConfig({ NODE_ENV: 'test', PRODUCT_MEDIA_NAMESPACE: 'Stage-2' }).productMediaNamespace).toBe('stage-2');
    expect(loadConfig({
      NODE_ENV: 'production',
      PRODUCT_MEDIA_NAMESPACE: 'dev',
      CLOUDINARY_CLOUD_NAME: 'test-cloud',
      CLOUDINARY_API_KEY: 'test-api-key',
      CLOUDINARY_API_SECRET: 'test-api-secret',
    }).productMediaNamespace).toBe('dev');
    expect(() => loadConfig({ NODE_ENV: 'test', PRODUCT_MEDIA_NAMESPACE: '../prod' })).toThrow('PRODUCT_MEDIA_NAMESPACE');
    expect(() => loadConfig({
      NODE_ENV: 'test',
      CLOUDINARY_CLOUD_NAME: 'test-cloud',
      CLOUDINARY_API_KEY: 'test-api-key',
      CLOUDINARY_API_SECRET: 'test-api-secret',
    })).toThrow('PRODUCT_MEDIA_NAMESPACE');
  });

  it('rejects provider metadata tampering and removes failed upload reservations', async () => {
    const fake = fakeStore();
    const provider = fakeStorage();
    const media = mediaService(fake.store, provider.storage);
    const intent = await media.createUploadIntent({ productId, variantId: null, ownerUserId, mimeType: 'image/jpeg', byteSize: 1024 });
    provider.setMetadata({
      provider: 'cloudinary', storageKey: intent.publicId, resourceType: 'video', contentType: 'video/mp4',
      byteSize: 1200, widthPx: 640, heightPx: 480, accessType: 'upload', createdAt: new Date(),
    });
    await expect(media.completeUpload({ productId, mediaId: intent.mediaId, ownerUserId }))
      .rejects.toMatchObject({ status: 422, code: 'INVALID_PRODUCT_MEDIA_UPLOAD' });
    expect(fake.assets.get(intent.mediaId)?.status).toBe('FAILED');
    expect(fake.references()).toHaveLength(0);
  });

  it('rejects an upload stored in a different Cloudinary Dynamic Folder than the signed intent', async () => {
    const fake = fakeStore();
    const provider = fakeStorage();
    const media = mediaService(fake.store, provider.storage);
    const intent = await media.createUploadIntent({ productId, variantId: null, ownerUserId, mimeType: 'image/jpeg', byteSize: 1024 });
    provider.setMetadata({
      provider: 'cloudinary',
      storageKey: intent.publicId,
      assetFolder: 'pod-commerce/dev/designed/products/another-product',
      resourceType: 'image',
      contentType: 'image/jpeg',
      byteSize: 1024,
      widthPx: 640,
      heightPx: 480,
      accessType: 'upload',
      createdAt: new Date(),
    });

    await expect(media.completeUpload({ productId, mediaId: intent.mediaId, ownerUserId }))
      .rejects.toMatchObject({ status: 422, code: 'INVALID_PRODUCT_MEDIA_UPLOAD' });
    expect(fake.assets.get(intent.mediaId)?.status).toBe('FAILED');
    expect(fake.references()).toHaveLength(0);
  });

  it('enforces local intent expiry and maps provider failures without returning raw messages', async () => {
    const expiredStore = fakeStore();
    const expiredProvider = fakeStorage();
    const expiredMedia = mediaService(expiredStore.store, expiredProvider.storage, 20, () => new Date(Date.now() + PRODUCT_MEDIA_UPLOAD_TTL_MS + 1));
    const expiredIntent = await expiredMedia.createUploadIntent({ productId, variantId: null, ownerUserId, mimeType: 'image/jpeg', byteSize: 10 });
    await expect(expiredMedia.completeUpload({ productId, mediaId: expiredIntent.mediaId, ownerUserId }))
      .rejects.toMatchObject({ status: 410, code: 'MEDIA_UPLOAD_EXPIRED' });
    expect(expiredProvider.storage.getMetadata).not.toHaveBeenCalled();

    const providerStore = fakeStore();
    const provider = fakeStorage();
    vi.mocked(provider.storage.getMetadata).mockRejectedValueOnce(Object.assign(new Error('secret-bearing provider response'), { http_code: 404 }));
    const service = mediaService(providerStore.store, provider.storage);
    const intent = await service.createUploadIntent({ productId, variantId: null, ownerUserId, mimeType: 'image/jpeg', byteSize: 10 });
    const result = await service.completeUpload({ productId, mediaId: intent.mediaId, ownerUserId }).catch((error: unknown) => error);
    expect(result).toMatchObject({ status: 409, code: 'MEDIA_PROVIDER_ASSET_NOT_FOUND' });
    expect(String(result)).not.toContain('secret-bearing provider response');
  });

  it('keeps completion idempotent after a database write fails and supports ordered galleries', async () => {
    const fake = fakeStore();
    const provider = fakeStorage();
    const media = mediaService(fake.store, provider.storage);
    const first = await media.createUploadIntent({ productId, variantId: null, ownerUserId, mimeType: 'image/jpeg', byteSize: 10 });
    vi.mocked(fake.store.updateMediaAssetReady).mockRejectedValueOnce(new Error('database failure with private details'));
    await expect(media.completeUpload({ productId, mediaId: first.mediaId, ownerUserId })).rejects.toThrow('database failure with private details');
    expect(fake.assets.get(first.mediaId)?.status).toBe('UPLOADING');
    await media.completeUpload({ productId, mediaId: first.mediaId, ownerUserId });
    await media.completeUpload({ productId, mediaId: first.mediaId, ownerUserId });
    expect(provider.storage.getMetadata).toHaveBeenCalledTimes(2);

    const second = await media.createUploadIntent({ productId, variantId: null, ownerUserId, mimeType: 'image/jpeg', byteSize: 10 });
    await media.completeUpload({ productId, mediaId: second.mediaId, ownerUserId });
    const gallery = await media.replaceGallery({ productId, variantId: null, mediaIds: [second.mediaId, first.mediaId] });
    const base = gallery.filter((item) => item.variantId === null && item.status === 'READY');
    expect(base.map((item) => item.id)).toEqual([second.mediaId, first.mediaId]);
    expect(base.filter((item) => item.isPrimary).map((item) => item.id)).toEqual([second.mediaId]);
    await expect(media.replaceGallery({ productId, variantId: null, mediaIds: [second.mediaId, second.mediaId] }))
      .rejects.toMatchObject({ status: 400, code: 'INVALID_PRODUCT_MEDIA_ORDER' });
    await media.replaceGallery({ productId, variantId: null, mediaIds: [first.mediaId] });
    expect(fake.references().map((reference) => reference.mediaId)).toEqual([first.mediaId]);
    expect(provider.storage.delete).not.toHaveBeenCalled();
  });

  it('exposes only READY public images in Customer product responses', async () => {
    const baseProduct = {
      id: productId,
      productTypeId: 'pty_media_test',
      name: 'Media test product',
      slug: 'media-test-product',
      description: null,
      metadata: {},
      optionConfig: { schemaVersion: 1, options: [] },
      baseArtworkMediaId: null,
      status: 'ACTIVE',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as ProductRow;
    const productType = {
      id: 'pty_media_test', code: 'media', name: 'Media', isActive: true,
      defaultMetadata: { schemaVersion: 1, fields: [] },
    };
    const mediaEntry = (id: string, status: string, visibility: string, variant: string | null): CatalogMediaEntry => ({
      id, variantId: variant, mimeType: 'image/jpeg', widthPx: 640, heightPx: 480,
      sortOrder: 0, isPrimary: true, storageKey: `pod-commerce/dev/product-media/${productId}/${variant === null ? `product/${id}` : `variant/${variant}/${id}`}`,
      provider: 'cloudinary', visibility, status, byteSize: 128_000n, ownerUserId, createdAt: new Date(),
    });
    const publicBase = mediaEntry('med_public_base', 'READY', 'PUBLIC', null);
    const pendingBase = mediaEntry('med_pending_base', 'UPLOADING', 'PUBLIC', null);
    const privateBase = mediaEntry('med_private_base', 'READY', 'PRIVATE', null);
    const publicVariant = mediaEntry('med_public_variant', 'READY', 'PUBLIC', variantId);
    const pendingVariant = mediaEntry('med_pending_variant', 'UPLOADING', 'PUBLIC', variantId);
    const store = {
      getProductBySlug: vi.fn().mockResolvedValue(baseProduct),
      getProductBundle: vi.fn().mockResolvedValue({
        product: baseProduct,
        productType,
        categories: [],
        variants: [{
          id: variantId, productId, sku: 'MEDIA-SKU', optionValues: {}, price: '10000.00', currency: 'VND',
          isDefault: true, status: 'ACTIVE',
        }],
        media: [publicBase, pendingBase, privateBase],
        variantMedia: [publicVariant, pendingVariant],
      }),
      getMetadataByCodes: vi.fn().mockResolvedValue([]),
    } as unknown as CatalogUnitOfWork;
    const provider = fakeStorage();
    const catalog = new ProductCatalogService(store, provider.storage);

    const result = await catalog.getPublicBySlug(baseProduct.slug);
    expect(result.media.map((item) => item.id)).toEqual([publicBase.id]);
    expect(result.media[0]?.url).toContain(publicBase.storageKey);
    expect(result.variants[0]?.media.map((item) => item.id)).toEqual([publicVariant.id]);
    expect(JSON.stringify(result)).not.toContain('storageKey');
  });

  it('uses the default variant image for a public product card when no base image exists', async () => {
    const baseProduct = {
      id: productId,
      name: 'Media test product',
      slug: 'media-test-product',
      description: null,
    } as ProductRow;
    const defaultVariantImage: CatalogMediaEntry = {
      id: 'med_default_variant',
      variantId,
      mimeType: 'image/webp',
      widthPx: 640,
      heightPx: 640,
      sortOrder: 0,
      isPrimary: true,
      storageKey: `pod-commerce/dev/product-media/${productId}/variant/${variantId}/med_default_variant`,
      provider: 'cloudinary',
      visibility: 'PUBLIC',
      status: 'READY',
      byteSize: 4000n,
      ownerUserId,
      createdAt: new Date(),
    };
    const store = {
      listProducts: vi.fn().mockResolvedValue({
        items: [{
          product: baseProduct,
          productType: { id: 'pty_media_test', code: 'media', name: 'Media' },
          categories: [],
          variantCount: 1,
          minPrice: '10000.00',
          maxPrice: '10000.00',
          primaryMedia: defaultVariantImage,
        }],
        total: 1,
      }),
    } as unknown as CatalogUnitOfWork;
    const provider = fakeStorage();
    const catalog = new ProductCatalogService(store, provider.storage);

    const result = await catalog.listPublic({ page: 1, pageSize: 20 });
    expect(result.data[0]?.media[0]).toMatchObject({ id: defaultVariantImage.id, variantId });
  });

  it('protects media routes and returns no signature to unauthenticated or read-only users', async () => {
    const fake = fakeStore();
    const provider = fakeStorage();
    const media = mediaService(fake.store, provider.storage);
    const app = await buildApp({
      config: loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }),
      identity: identity(),
      productMedia: media,
    });
    try {
      const unauthorized = await app.inject({
        method: 'POST', url: `/api/v1/admin/catalog/products/${productId}/media/upload-intents`,
        payload: { mimeType: 'image/jpeg', byteSize: 100 },
      });
      const forbidden = await app.inject({
        method: 'POST', url: `/api/v1/admin/catalog/products/${productId}/media/upload-intents`,
        headers: { authorization: 'Bearer read-only' },
        payload: { mimeType: 'image/jpeg', byteSize: 100 },
      });
      expect(unauthorized.statusCode).toBe(401);
      expect(forbidden.statusCode).toBe(403);

      const accepted = await app.inject({
        method: 'POST', url: `/api/v1/admin/catalog/products/${productId}/media/upload-intents`,
        headers: { authorization: 'Bearer admin-token' },
        payload: { mimeType: 'image/jpeg', byteSize: 100 },
      });
      expect(accepted.statusCode).toBe(201);
      expect(accepted.headers['cache-control']).toBe('private, no-store');
      expect(accepted.json().data).toMatchObject({ publicId: expect.stringContaining(productId), allowedFormats: 'jpg,jpeg,png,webp' });
      expect(accepted.body).not.toContain('api_secret');

      const listed = await app.inject({
        method: 'GET',
        url: `/api/v1/admin/catalog/products/${productId}/media`,
        headers: { authorization: 'Bearer admin-token' },
      });
      expect(listed.statusCode).toBe(200);
      expect(listed.headers['cache-control']).toBe('private, no-store');
      expect(listed.json().data).toMatchObject([{ status: 'UPLOADING' }]);

      const mediaId = accepted.json().data.mediaId as string;
      vi.mocked(fake.store.updateMediaAssetReady).mockRejectedValueOnce(new Error('database password must not reach the response'));
      const failedFinalize = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/catalog/products/${productId}/media/upload-intents/${mediaId}/complete`,
        headers: { authorization: 'Bearer admin-token' },
      });
      expect(failedFinalize.statusCode).toBe(500);
      expect(failedFinalize.body).not.toContain('database password must not reach the response');
    } finally {
      await app.close();
    }
  });
});
