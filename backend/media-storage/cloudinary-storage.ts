import { v2 as cloudinary } from 'cloudinary';
import type { CloudinaryConfig } from '../src/config.js';
import type {
  StorageAsset,
  StoragePort,
  StorageResourceType,
  StorageVisibility,
  StorageUploadInput,
} from '../core/contracts/storage.js';

function cloudinaryType(visibility: StorageVisibility): 'upload' | 'authenticated' {
  return visibility === 'private' ? 'authenticated' : 'upload';
}

export function createCloudinaryStorage(config: CloudinaryConfig): StoragePort {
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
  }): StorageAsset {
    const resourceType: StorageResourceType =
      response.resource_type === 'video' || response.resource_type === 'raw'
        ? response.resource_type
        : 'image';

    return {
      provider: 'cloudinary',
      storageKey: response.public_id,
      resourceType,
      contentType: response.format,
      byteSize: response.bytes,
      ...(response.width === undefined ? {} : { widthPx: response.width }),
      ...(response.height === undefined ? {} : { heightPx: response.height }),
    };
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
  };
}
