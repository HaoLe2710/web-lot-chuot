import { v2 as cloudinary } from 'cloudinary';
import type {
  DirectUploadInput,
  DirectUploadAuthorization,
  ProductImageRendition,
  StorageAsset,
  StoragePort,
  StorageResourceType,
  StorageVisibility,
  StorageUploadInput,
} from '../../contracts/storage.js';

function cloudinaryType(visibility: StorageVisibility): 'upload' | 'authenticated' {
  return visibility === 'private' ? 'authenticated' : 'upload';
}

export interface CloudinaryStorageConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export function createCloudinaryStorage(config: CloudinaryStorageConfig): StoragePort {
  cloudinary.config({
    cloud_name: config.cloudName,
    api_key: config.apiKey,
    api_secret: config.apiSecret,
    secure: true,
  });

  function mapAsset(response: {
    public_id: string;
    resource_type: string;
    format: string;
    bytes: number;
    width?: number;
    height?: number;
    type?: string;
    asset_folder?: string;
    created_at?: string;
  }): StorageAsset {
    const resourceType: StorageResourceType = response.resource_type === 'image' || response.resource_type === 'video' || response.resource_type === 'raw'
      ? response.resource_type
      : 'auto';

    return {
      provider: 'cloudinary',
      storageKey: response.public_id,
      ...(response.asset_folder === undefined ? {} : { assetFolder: response.asset_folder }),
      resourceType,
      contentType: imageMimeType(response.format),
      byteSize: response.bytes,
      ...(response.width === undefined ? {} : { widthPx: response.width }),
      ...(response.height === undefined ? {} : { heightPx: response.height }),
      ...(response.type === undefined ? {} : { accessType: response.type }),
      ...(response.created_at === undefined ? {} : { createdAt: new Date(response.created_at) }),
    };
  }

  function directUpload(input: DirectUploadInput): DirectUploadAuthorization {
    const timestamp = Math.floor(Date.now() / 1000);
    const uploadType = cloudinaryType(input.visibility);
    const parameters = {
      allowed_formats: input.allowedFormats,
      asset_folder: input.assetFolder,
      overwrite: input.overwrite,
      public_id: input.storageKey,
      timestamp,
      type: uploadType,
    };
    return {
      cloudName: config.cloudName,
      apiKey: config.apiKey,
      uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/image/upload`,
      timestamp,
      signature: cloudinary.utils.api_sign_request(parameters, config.apiSecret),
      assetFolder: input.assetFolder,
      publicId: input.storageKey,
      allowedFormats: input.allowedFormats,
      uploadType,
      overwrite: input.overwrite,
    };
  }

  function productImageUrl(storageKey: string, rendition: ProductImageRendition): string {
    const transformation = rendition === 'thumbnail'
      ? [{ width: 640, height: 640, crop: 'fill' as const, gravity: 'auto' as const, quality: 'auto' as const, fetch_format: 'auto' as const }]
      : [{ width: 1800, crop: 'limit' as const, quality: 'auto' as const, fetch_format: 'auto' as const }];
    return cloudinary.url(storageKey, {
      secure: true,
      type: 'upload',
      transformation,
    });
  }

  return {
    async upload(input: StorageUploadInput) {
      const response = await cloudinary.uploader.upload(input.source, {
        public_id: input.storageKey,
        overwrite: false,
        resource_type: input.resourceType ?? 'auto',
        type: cloudinaryType(input.visibility),
      });
      return mapAsset(response);
    },
    async getMetadata(storageKey: string, visibility: StorageVisibility) {
      const response = await cloudinary.api.resource(storageKey, {
        resource_type: 'image',
        type: cloudinaryType(visibility),
      });
      return mapAsset(response);
    },
    async delete(storageKey: string, visibility: StorageVisibility) {
      await cloudinary.uploader.destroy(storageKey, {
        resource_type: 'image',
        type: cloudinaryType(visibility),
      });
    },
    getAccessUrl(storageKey: string, visibility: StorageVisibility) {
      return cloudinary.url(storageKey, {
        secure: true,
        type: cloudinaryType(visibility),
        sign_url: visibility === 'private',
      });
    },
    createDirectUpload: directUpload,
    getProductImageUrl: productImageUrl,
  };
}

function imageMimeType(format: string): string {
  switch (format.toLowerCase()) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'avif':
      return 'image/avif';
    default:
      return `image/${format.toLowerCase()}`;
  }
}
