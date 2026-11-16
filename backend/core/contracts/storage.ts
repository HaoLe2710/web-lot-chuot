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
  resourceType: StorageResourceType;
  contentType: string;
  byteSize: number;
  widthPx?: number;
  heightPx?: number;
}

export interface StoragePort {
  upload(input: StorageUploadInput): Promise<StorageAsset>;
  getMetadata(storageKey: string, visibility: StorageVisibility): Promise<StorageAsset>;
  delete(storageKey: string, visibility: StorageVisibility): Promise<void>;
  getAccessUrl(storageKey: string, visibility: StorageVisibility): string;
}
