import { describe, expect, it } from 'vitest';
import { MediaPathResolutionError, MediaPathResolver } from '../core/shared/media-path-resolver.js';
import { loadConfig } from '../src/config.js';

const configuration = loadConfig({ NODE_ENV: 'test' }).mediaPathConfiguration;

function copyConfiguration() {
  return structuredClone(configuration);
}

describe('MediaPathResolver', () => {
  it('renders the declared public purpose folders under the environment namespace', () => {
    const paths = new MediaPathResolver(configuration);

    expect(paths.resolve({
      purpose: 'designed', namespace: 'dev', productId: 'prd_123', mediaId: 'med_456',
    })).toEqual({
      purpose: 'designed',
      assetFolder: 'pod-commerce/dev/designed/products/prd_123',
      publicId: 'pod-commerce/dev/designed/products/prd_123/med_456',
      storageKey: 'pod-commerce/dev/designed/products/prd_123/med_456',
      visibility: 'public',
      overwrite: false,
    });
    expect(paths.resolve({
      purpose: 'blog', namespace: 'dev', postId: 'post_123', mediaId: 'med_456',
    }).assetFolder).toBe('pod-commerce/dev/blog/post_123');
    expect(paths.resolve({
      purpose: 'web-content', namespace: 'dev', section: 'home-hero', mediaId: 'med_456',
    }).assetFolder).toBe('pod-commerce/dev/web-content/home-hero');
  });

  it('uses the order creation date in Ho Chi Minh time and names one or many custom images safely', () => {
    const paths = new MediaPathResolver(configuration);
    const orderCreatedAt = new Date('2026-11-17T18:15:00.000Z');

    expect(paths.resolve({
      purpose: 'custom', namespace: 'dev', orderCode: 'ORD-2026-0042', orderCreatedAt,
      imageCount: 1, imageNumber: 1,
    })).toMatchObject({
      assetFolder: 'pod-commerce/dev/custom/11182026',
      publicId: 'pod-commerce/dev/custom/11182026/ORD-2026-0042',
      visibility: 'authenticated',
    });
    expect(paths.resolve({
      purpose: 'custom', namespace: 'dev', orderCode: 'ORD-2026-0042', orderCreatedAt,
      imageCount: 3, imageNumber: 2,
    }).publicId).toBe('pod-commerce/dev/custom/11182026/ORD-2026-0042_02');
    expect(paths.resolve({
      purpose: 'custom', namespace: 'dev', orderCode: 'ORD-2026-0042', orderCreatedAt,
      imageCount: 100, imageNumber: 100,
    }).publicId).toBe('pod-commerce/dev/custom/11182026/ORD-2026-0042_100');
  });

  it('rejects traversal, undeclared purposes, and missing context placeholders', () => {
    const paths = new MediaPathResolver(configuration);
    expect(() => paths.resolve({
      purpose: 'designed', namespace: 'dev', productId: '../other', mediaId: 'med_1',
    })).toThrow(MediaPathResolutionError);
    expect(() => paths.resolve({
      purpose: 'custom', namespace: 'dev', orderCode: 'ORD/2026', orderCreatedAt: new Date(),
      imageCount: 1, imageNumber: 1,
    })).toThrow(MediaPathResolutionError);
    expect(() => paths.resolve({
      purpose: 'custom', namespace: 'dev', orderCode: 'ORD-1', orderCreatedAt: new Date(),
      imageCount: 2, imageNumber: 3,
    })).toThrow(MediaPathResolutionError);
    expect(() => paths.resolve({
      purpose: 'unknown', namespace: 'dev', productId: 'prd_1', mediaId: 'med_1',
    } as unknown as Parameters<MediaPathResolver['resolve']>[0])).toThrow(MediaPathResolutionError);
  });

  it('rejects malformed config, unsafe templates, and absent required placeholders', () => {
    const malformed = copyConfiguration() as unknown as Record<string, unknown>;
    malformed.version = 2;
    expect(() => new MediaPathResolver(malformed)).toThrow('media-paths.json is invalid');

    const changedPrefix = copyConfiguration();
    changedPrefix.prefixTemplate = 'other/{namespace}';
    expect(() => new MediaPathResolver(changedPrefix)).toThrow('media-paths.json is invalid');

    const missingPlaceholder = copyConfiguration();
    missingPlaceholder.purposes.designed.folderTemplate = 'designed/products';
    expect(() => new MediaPathResolver(missingPlaceholder)).toThrow('media-paths.json is invalid');

    const traversal = copyConfiguration();
    traversal.purposes.blog.folderTemplate = '../blog/{postId}';
    expect(() => new MediaPathResolver(traversal)).toThrow('media-paths.json is invalid');

    const undeclaredPlaceholder = copyConfiguration();
    undeclaredPlaceholder.purposes['web-content'].folderTemplate = 'web-content/{section}/{tenantId}';
    expect(() => new MediaPathResolver(undeclaredPlaceholder)).toThrow('media-paths.json is invalid');
  });

  it('keeps old product and variant storage keys resolvable when new folders change', () => {
    const changedConfiguration = copyConfiguration();
    changedConfiguration.purposes.designed.folderTemplate = 'catalog/v2/{productId}';
    const paths = new MediaPathResolver(changedConfiguration);
    const legacyProductKey = 'pod-commerce/dev/product-media/prd_123/product/med_456';
    const legacyVariantKey = 'pod-commerce/dev/product-media/prd_123/variant/var_789/med_456';

    expect(paths.parseLegacyDesignedTarget(legacyProductKey, {
      namespace: 'dev', productId: 'prd_123', mediaId: 'med_456',
    })).toEqual({ productId: 'prd_123', variantId: null, mediaId: 'med_456' });
    expect(paths.parseLegacyDesignedTarget(legacyVariantKey, {
      namespace: 'dev', productId: 'prd_123', mediaId: 'med_456',
    })).toEqual({ productId: 'prd_123', variantId: 'var_789', mediaId: 'med_456' });
    expect(paths.resolve({
      purpose: 'designed', namespace: 'dev', productId: 'prd_123', mediaId: 'med_new',
    }).publicId).toBe('pod-commerce/dev/catalog/v2/prd_123/med_new');
  });
});
