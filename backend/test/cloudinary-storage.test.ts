import { v2 as cloudinary } from 'cloudinary';
import { describe, expect, it } from 'vitest';
import { createCloudinaryStorage } from '../core/infrastructure/storage/cloudinary-storage.js';

describe('Cloudinary storage', () => {
  it('signs Dynamic Folder fields and uses authenticated upload and delivery for private media', () => {
    const apiSecret = 'unit-test-secret';
    const storage = createCloudinaryStorage({
      cloudName: 'test-cloud',
      apiKey: 'test-api-key',
      apiSecret,
    });
    const authorization = storage.createDirectUpload({
      storageKey: 'pod-commerce/dev/custom/11182026/ORD-42',
      assetFolder: 'pod-commerce/dev/custom/11182026',
      visibility: 'private',
      allowedFormats: 'jpg,jpeg,png,webp',
      overwrite: false,
    });

    const signedParameters = {
      allowed_formats: 'jpg,jpeg,png,webp',
      asset_folder: 'pod-commerce/dev/custom/11182026',
      overwrite: false,
      public_id: 'pod-commerce/dev/custom/11182026/ORD-42',
      timestamp: authorization.timestamp,
      type: 'authenticated',
    };
    expect(authorization.signature).toBe(cloudinary.utils.api_sign_request(signedParameters, apiSecret));
    expect(authorization).toMatchObject({
      assetFolder: signedParameters.asset_folder,
      publicId: signedParameters.public_id,
      uploadType: 'authenticated',
      overwrite: false,
    });
    expect(authorization.uploadUrl).toBe('https://api.cloudinary.com/v1_1/test-cloud/image/upload');

    const authenticatedUrl = storage.getAccessUrl(signedParameters.public_id, 'private');
    expect(authenticatedUrl).toContain('/authenticated/');
    expect(authenticatedUrl).toContain('/s--');
  });
});
