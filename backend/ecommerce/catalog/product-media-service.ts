import type { StorageAsset, StoragePort } from '../../core/contracts/storage.js';
import { createEntityId } from '../../core/ids/entity-id.js';
import type { CatalogMediaEntry, CatalogUnitOfWork, MediaAssetRow, ReadyMediaMetadata } from '../../core/repositories/catalog-store.js';
import { DomainError } from '../../core/shared/domain-error.js';
import type { MediaPathResolver } from '../../core/shared/media-path-resolver.js';

export const PRODUCT_MEDIA_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const PRODUCT_MEDIA_MAX_PER_PRODUCT = 20;
export const PRODUCT_MEDIA_UPLOAD_TTL_MS = 10 * 60 * 1000;
export const PRODUCT_MEDIA_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

const allowedFormats = 'jpg,jpeg,png,webp';
const maxImageDimension = 12_000;

export interface ProductMediaItem {
  id: string;
  variantId: string | null;
  mimeType: string;
  byteSize: number;
  widthPx: number | null;
  heightPx: number | null;
  sortOrder: number;
  isPrimary: boolean;
  status: 'UPLOADING' | 'READY' | 'FAILED' | 'DELETED';
  url?: string;
  thumbnailUrl?: string;
}

export interface ProductMediaUploadIntent {
  mediaId: string;
  uploadUrl: string;
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  assetFolder: string;
  publicId: string;
  allowedFormats: string;
  uploadType: 'upload' | 'authenticated';
  overwrite: false;
  expiresAt: string;
}

function isAllowedMimeType(value: string): boolean {
  return PRODUCT_MEDIA_ALLOWED_MIME_TYPES.some((mimeType) => mimeType === value.toLowerCase());
}

function safeProviderCode(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('http_code' in error)) return undefined;
  const value = (error as { http_code?: unknown }).http_code;
  return typeof value === 'number' && Number.isInteger(value) ? value : undefined;
}

function invalidUpload(): DomainError {
  return new DomainError(
    422,
    'INVALID_PRODUCT_MEDIA_UPLOAD',
    'Unprocessable Content',
    'The uploaded file does not meet the product image requirements.',
  );
}

function mediaItem(entry: CatalogMediaEntry, storage: StoragePort | undefined): ProductMediaItem {
  const ready = entry.status === 'READY' && entry.visibility === 'PUBLIC' && entry.provider === 'cloudinary';
  return {
    id: entry.id,
    variantId: entry.variantId,
    mimeType: entry.mimeType,
    byteSize: Number(entry.byteSize),
    widthPx: entry.widthPx,
    heightPx: entry.heightPx,
    sortOrder: entry.sortOrder,
    isPrimary: entry.isPrimary,
    status: entry.status as ProductMediaItem['status'],
    ...(ready && storage ? {
      url: storage.getProductImageUrl(entry.storageKey, 'display'),
      thumbnailUrl: storage.getProductImageUrl(entry.storageKey, 'thumbnail'),
    } : {}),
  };
}

export class ProductMediaService {
  constructor(
    private readonly store: CatalogUnitOfWork,
    private readonly paths: MediaPathResolver,
    private readonly storage?: StoragePort,
    private readonly maxPerProduct = PRODUCT_MEDIA_MAX_PER_PRODUCT,
    private readonly now: () => Date = () => new Date(),
    private readonly namespace = 'dev',
  ) {}

  async list(productId: string): Promise<ProductMediaItem[]> {
    const product = await this.store.getProduct(productId);
    if (!product) throw new DomainError(404, 'PRODUCT_NOT_FOUND', 'Not Found', 'Product was not found.');
    const [entries, pending] = await Promise.all([
      this.store.listProductMedia(productId),
      this.store.listPendingProductMedia(productId, this.legacyStorageKeyPrefix(productId)),
    ]);
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    for (const asset of pending) {
      const target = this.uploadTarget(asset, productId);
      if (!target) continue;
      const entry: CatalogMediaEntry = {
        id: asset.id,
        variantId: target.variantId,
        mimeType: asset.mimeType,
        widthPx: asset.widthPx,
        heightPx: asset.heightPx,
        sortOrder: 0,
        isPrimary: false,
        storageKey: asset.storageKey,
        provider: asset.provider,
        visibility: asset.visibility,
        status: asset.status,
        byteSize: asset.byteSize,
        ownerUserId: asset.ownerUserId,
        createdAt: asset.createdAt,
      };
      if (!byId.has(entry.id)) byId.set(entry.id, entry);
    }
    return [...byId.values()].map((entry) => mediaItem(entry, this.storage));
  }

  async createUploadIntent(input: {
    productId: string;
    variantId: string | null;
    ownerUserId: string;
    mimeType: string;
    byteSize: number;
  }): Promise<ProductMediaUploadIntent> {
    if (!this.storage) {
      throw new DomainError(503, 'MEDIA_PROVIDER_NOT_CONFIGURED', 'Service Unavailable', 'Product image uploads are not configured.');
    }
    if (!isAllowedMimeType(input.mimeType) || !Number.isInteger(input.byteSize) || input.byteSize < 1 || input.byteSize > PRODUCT_MEDIA_MAX_FILE_BYTES) {
      throw invalidUpload();
    }

    const mediaId = createEntityId('med');
    const resolvedPath = this.paths.resolve({
      purpose: 'designed',
      namespace: this.namespace,
      productId: input.productId,
      mediaId,
    });
    const visibility = resolvedPath.visibility === 'public' ? 'public' : 'private';
    const authorization = this.storage.createDirectUpload({
      storageKey: resolvedPath.storageKey,
      assetFolder: resolvedPath.assetFolder,
      visibility,
      allowedFormats,
      overwrite: resolvedPath.overwrite,
    });
    const intent = await this.store.transaction(async (transaction) => {
      const product = await transaction.lockProductMedia(input.productId);
      if (!product) throw new DomainError(404, 'PRODUCT_NOT_FOUND', 'Not Found', 'Product was not found.');
      if (product.status === 'ARCHIVED') {
        throw new DomainError(409, 'PRODUCT_ARCHIVED', 'Conflict', 'Archived products cannot receive new images.');
      }
      if (input.variantId && !await transaction.getVariant(input.productId, input.variantId)) {
        throw new DomainError(404, 'PRODUCT_VARIANT_NOT_FOUND', 'Not Found', 'Product variant was not found.');
      }
      if (await transaction.countProductMedia(input.productId, this.legacyStorageKeyPrefix(input.productId)) >= this.maxPerProduct) {
        throw new DomainError(409, 'PRODUCT_MEDIA_LIMIT_REACHED', 'Conflict', `A product can have at most ${this.maxPerProduct} images.`);
      }
      const row = await transaction.createMediaAsset({
        id: mediaId,
        provider: 'cloudinary',
        storageKey: resolvedPath.storageKey,
        assetFolder: resolvedPath.assetFolder,
        mediaPurpose: resolvedPath.purpose,
        targetProductId: input.productId,
        targetVariantId: input.variantId,
        kind: 'PRODUCT',
        visibility: visibility === 'public' ? 'PUBLIC' : 'PRIVATE',
        status: 'UPLOADING',
        mimeType: input.mimeType.toLowerCase(),
        byteSize: BigInt(input.byteSize),
        ownerUserId: input.ownerUserId,
      });
      return row;
    });

    return {
      mediaId,
      uploadUrl: authorization.uploadUrl,
      cloudName: authorization.cloudName,
      apiKey: authorization.apiKey,
      timestamp: authorization.timestamp,
      signature: authorization.signature,
      assetFolder: authorization.assetFolder,
      publicId: authorization.publicId,
      allowedFormats: authorization.allowedFormats,
      uploadType: authorization.uploadType,
      overwrite: authorization.overwrite,
      expiresAt: new Date(intent.createdAt.getTime() + PRODUCT_MEDIA_UPLOAD_TTL_MS).toISOString(),
    };
  }

  async completeUpload(input: { productId: string; mediaId: string; ownerUserId: string }): Promise<ProductMediaItem> {
    const initial = await this.store.getMediaAsset(input.mediaId);
    if (!initial || initial.kind !== 'PRODUCT' || initial.provider !== 'cloudinary' || initial.ownerUserId !== input.ownerUserId) {
      throw new DomainError(404, 'MEDIA_UPLOAD_NOT_FOUND', 'Not Found', 'The upload request was not found.');
    }
    const target = this.uploadTarget(initial, input.productId);
    if (!target) {
      throw new DomainError(404, 'MEDIA_UPLOAD_NOT_FOUND', 'Not Found', 'The upload request was not found.');
    }
    const variantId = target.variantId;
    if (initial.status === 'READY') {
      const existing = (await this.store.listProductMedia(input.productId)).find((entry) => entry.id === input.mediaId);
      if (existing) return mediaItem(existing, this.storage);
    }
    if (initial.status !== 'UPLOADING') {
      throw new DomainError(409, 'MEDIA_UPLOAD_NOT_ACTIVE', 'Conflict', 'This upload request is no longer active.');
    }
    if (this.now().getTime() - initial.createdAt.getTime() > PRODUCT_MEDIA_UPLOAD_TTL_MS) {
      await this.failUpload(input.productId, input.mediaId);
      throw new DomainError(410, 'MEDIA_UPLOAD_EXPIRED', 'Gone', 'The upload request expired. Start a new upload.');
    }
    if (!this.storage) {
      throw new DomainError(503, 'MEDIA_PROVIDER_NOT_CONFIGURED', 'Service Unavailable', 'Product image uploads are not configured.');
    }

    let asset: StorageAsset;
    try {
      asset = await this.storage.getMetadata(initial.storageKey, 'public');
    } catch (error) {
      const assetNotFound = safeProviderCode(error) === 404;
      const status = assetNotFound ? 409 : 502;
      const code = assetNotFound ? 'MEDIA_PROVIDER_ASSET_NOT_FOUND' : 'MEDIA_PROVIDER_UNAVAILABLE';
      const title = assetNotFound ? 'Conflict' : 'Bad Gateway';
      const detail = assetNotFound
        ? 'The uploaded image was not found in the configured media environment. Retry the upload.'
        : 'The media provider could not verify the uploaded image.';
      throw new DomainError(status, code, title, detail);
    }

    const cloudCreatedAt = asset.createdAt?.getTime();
    const widthPx = Number(asset.widthPx);
    const heightPx = Number(asset.heightPx);
    const withinProviderWindow = cloudCreatedAt !== undefined &&
      cloudCreatedAt >= initial.createdAt.getTime() - 60_000 &&
      cloudCreatedAt <= this.now().getTime() + 60_000;
    if (
      asset.storageKey !== initial.storageKey ||
      (initial.assetFolder !== null && asset.assetFolder !== initial.assetFolder) ||
      asset.provider !== 'cloudinary' ||
      asset.resourceType !== 'image' ||
      asset.accessType !== 'upload' ||
      !isAllowedMimeType(asset.contentType) ||
      !Number.isInteger(asset.byteSize) || asset.byteSize < 1 || asset.byteSize > PRODUCT_MEDIA_MAX_FILE_BYTES ||
      !Number.isInteger(widthPx) || !Number.isInteger(heightPx) ||
      widthPx < 1 || heightPx < 1 || widthPx > maxImageDimension || heightPx > maxImageDimension ||
      !withinProviderWindow
    ) {
      await this.failUpload(input.productId, input.mediaId);
      throw invalidUpload();
    }

    const committed = await this.store.transaction(async (transaction) => {
      const product = await transaction.lockProductMedia(input.productId);
      if (!product) throw new DomainError(404, 'PRODUCT_NOT_FOUND', 'Not Found', 'Product was not found.');
      if (variantId && !await transaction.getVariant(input.productId, variantId)) {
        throw new DomainError(404, 'PRODUCT_VARIANT_NOT_FOUND', 'Not Found', 'Product variant was not found.');
      }
      const current = await transaction.getMediaAsset(input.mediaId);
      if (!current || current.ownerUserId !== input.ownerUserId || current.storageKey !== initial.storageKey) {
        throw new DomainError(404, 'MEDIA_UPLOAD_NOT_FOUND', 'Not Found', 'The upload request was not found.');
      }
      if (current.status === 'READY') return transaction.listProductMedia(input.productId);
      if (current.status !== 'UPLOADING') {
        throw new DomainError(409, 'MEDIA_UPLOAD_NOT_ACTIVE', 'Conflict', 'This upload request is no longer active.');
      }
      const metadata: ReadyMediaMetadata = {
        mimeType: asset.contentType,
        byteSize: BigInt(asset.byteSize),
        widthPx,
        heightPx,
      };
      const ready = await transaction.updateMediaAssetReady(input.mediaId, metadata);
      if (!ready) throw new DomainError(409, 'MEDIA_UPLOAD_NOT_ACTIVE', 'Conflict', 'This upload request is no longer active.');
      await transaction.reserveProductMedia(input.productId, variantId, input.mediaId);
      await transaction.ensureProductMediaPrimary(input.productId, variantId, input.mediaId);
      return transaction.listProductMedia(input.productId);
    });
    const finalizedEntry = committed.find((entry) => entry.id === input.mediaId && entry.variantId === variantId);
    if (!finalizedEntry) throw new DomainError(500, 'MEDIA_FINALIZE_FAILED', 'Internal Server Error', 'The image could not be finalized.');
    return mediaItem(finalizedEntry, this.storage);
  }

  async cancelUpload(input: { productId: string; mediaId: string; ownerUserId: string }): Promise<void> {
    const asset = await this.store.getMediaAsset(input.mediaId);
    if (!asset || asset.ownerUserId !== input.ownerUserId || !this.uploadTarget(asset, input.productId)) {
      throw new DomainError(404, 'MEDIA_UPLOAD_NOT_FOUND', 'Not Found', 'The upload request was not found.');
    }
    if (asset.status !== 'UPLOADING') {
      throw new DomainError(409, 'MEDIA_UPLOAD_NOT_ACTIVE', 'Conflict', 'This upload request is no longer active.');
    }
    await this.failUpload(input.productId, input.mediaId);
  }

  async replaceGallery(input: {
    productId: string;
    variantId: string | null;
    mediaIds: string[];
  }): Promise<ProductMediaItem[]> {
    if (input.mediaIds.length > this.maxPerProduct || new Set(input.mediaIds).size !== input.mediaIds.length) {
      throw new DomainError(400, 'INVALID_PRODUCT_MEDIA_ORDER', 'Bad Request', `Choose up to ${this.maxPerProduct} distinct product images.`);
    }
    await this.store.transaction(async (transaction) => {
      const product = await transaction.lockProductMedia(input.productId);
      if (!product) throw new DomainError(404, 'PRODUCT_NOT_FOUND', 'Not Found', 'Product was not found.');
      if (input.variantId && !await transaction.getVariant(input.productId, input.variantId)) {
        throw new DomainError(404, 'PRODUCT_VARIANT_NOT_FOUND', 'Not Found', 'Product variant was not found.');
      }
      const pendingUploads = await transaction.listPendingProductMedia(
        input.productId,
        this.legacyStorageKeyPrefix(input.productId),
      );
      if (pendingUploads.some((asset) => this.uploadTarget(asset, input.productId)?.variantId === input.variantId)) {
        throw new DomainError(409, 'MEDIA_UPLOAD_IN_PROGRESS', 'Conflict', 'Wait for the current image upload to finish before changing this gallery.');
      }
      const rows = await transaction.listMediaAssetsForProduct(input.productId, input.mediaIds);
      const assets = new Map(rows.map((asset) => [asset.id, asset]));
      if (assets.size !== input.mediaIds.length) {
        throw new DomainError(409, 'MEDIA_NOT_ATTACHED_TO_PRODUCT', 'Conflict', 'Only images already attached to this product can be reordered.');
      }
      if (input.mediaIds.some((id) => {
        const asset = assets.get(id);
        return !asset || asset.status !== 'READY' || asset.visibility !== 'PUBLIC' || asset.kind !== 'PRODUCT';
      })) {
        throw new DomainError(409, 'MEDIA_NOT_READY', 'Conflict', 'Only ready public product images can be added to a gallery.');
      }
      await transaction.replaceProductMediaGallery(input.productId, input.variantId, input.mediaIds);
    });
    return this.list(input.productId);
  }

  private async failUpload(productId: string, mediaId: string): Promise<void> {
    await this.store.transaction(async (transaction) => {
      await transaction.lockProductMedia(productId);
      const current = await transaction.getMediaAsset(mediaId);
      if (!current || current.status !== 'UPLOADING') return;
      await transaction.updateMediaAssetStatus(mediaId, 'FAILED');
      await transaction.removeProductMedia(productId, mediaId);
    });
  }

  private legacyStorageKeyPrefix(productId: string): string {
    return this.paths.legacyDesignedStorageKeyPrefix(this.namespace, productId);
  }

  private uploadTarget(asset: MediaAssetRow, expectedProductId: string): { variantId: string | null } | undefined {
    if (
      asset.mediaPurpose === 'designed' &&
      asset.targetProductId === expectedProductId &&
      typeof asset.assetFolder === 'string' &&
      (asset.targetVariantId === null || asset.targetVariantId.length > 0)
    ) {
      return { variantId: asset.targetVariantId };
    }
    if (
      asset.mediaPurpose === null &&
      asset.targetProductId === null &&
      asset.targetVariantId === null &&
      asset.assetFolder === null
    ) {
      const legacy = this.paths.parseLegacyDesignedTarget(asset.storageKey, {
        namespace: this.namespace,
        productId: expectedProductId,
        mediaId: asset.id,
      });
      if (legacy) return { variantId: legacy.variantId };
    }
    return undefined;
  }
}
