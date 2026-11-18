export type StorageVisibility = 'public' | 'private';
export type StorageResourceType = 'image' | 'video' | 'raw' | 'auto';

export interface StorageUploadInput {
  source: string;
  storageKey: string;
  visibility: StorageVisibility;
  resourceType?: StorageResourceType;
}

export interface StorageAsset {
  provider: string;
  storageKey: string;
  assetFolder?: string;
  resourceType: StorageResourceType;
  contentType: string;
  byteSize: number;
  widthPx?: number;
  heightPx?: number;
  accessType?: string;
  createdAt?: Date;
}

export interface DirectUploadAuthorization {
  cloudName: string;
  apiKey: string;
  uploadUrl: string;
  timestamp: number;
  signature: string;
  assetFolder: string;
  publicId: string;
  allowedFormats: string;
  uploadType: 'upload' | 'authenticated';
  overwrite: false;
}

export type ProductImageRendition = 'display' | 'thumbnail';

export interface DirectUploadInput {
  storageKey: string;
  assetFolder: string;
  visibility: StorageVisibility;
  allowedFormats: string;
  overwrite: false;
}

export interface StoragePort {
  upload(input: StorageUploadInput): Promise<StorageAsset>;
  getMetadata(storageKey: string, visibility: StorageVisibility): Promise<StorageAsset>;
  delete(storageKey: string, visibility: StorageVisibility): Promise<void>;
  getAccessUrl(storageKey: string, visibility: StorageVisibility): string;
  createDirectUpload(input: DirectUploadInput): DirectUploadAuthorization;
  getProductImageUrl(storageKey: string, rendition: ProductImageRendition): string;
}
