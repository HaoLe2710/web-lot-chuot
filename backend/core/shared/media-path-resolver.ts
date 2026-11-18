export const MEDIA_PATH_PURPOSES = ['designed', 'custom', 'blog', 'web-content'] as const;

export type MediaPathPurpose = (typeof MEDIA_PATH_PURPOSES)[number];
export type MediaPathVisibility = 'public' | 'authenticated';

export interface MediaPathPurposeConfiguration {
  folderTemplate: string;
  fileNaming: {
    singleImage: string;
    multipleImages: string;
  };
  visibility: MediaPathVisibility;
}

export interface MediaPathConfiguration {
  version: 1;
  prefixTemplate: string;
  timeZone: 'Asia/Ho_Chi_Minh';
  overwrite: false;
  purposes: Record<MediaPathPurpose, MediaPathPurposeConfiguration>;
  legacy: {
    designedProductFolderTemplate: string;
    designedProductStorageKeyTemplate: string;
    designedVariantStorageKeyTemplate: string;
  };
}

export type MediaPathResolveInput =
  | {
      purpose: 'designed';
      namespace: string;
      productId: string;
      mediaId: string;
    }
  | {
      purpose: 'custom';
      namespace: string;
      orderCode: string;
      orderCreatedAt: Date;
      imageCount: number;
      imageNumber: number;
    }
  | {
      purpose: 'blog';
      namespace: string;
      postId: string;
      mediaId: string;
    }
  | {
      purpose: 'web-content';
      namespace: string;
      section: string;
      mediaId: string;
    };

export interface ResolvedMediaPath {
  purpose: MediaPathPurpose;
  assetFolder: string;
  publicId: string;
  storageKey: string;
  visibility: MediaPathVisibility;
  overwrite: false;
}

export interface LegacyDesignedTarget {
  productId: string;
  variantId: string | null;
  mediaId: string;
}

export class MediaPathConfigurationError extends Error {
  readonly code = 'MEDIA_PATH_CONFIG_INVALID';

  constructor() {
    super('backend/config/media-paths.json is invalid.');
    this.name = 'MediaPathConfigurationError';
  }
}

export class MediaPathResolutionError extends Error {
  readonly code = 'MEDIA_PATH_RESOLUTION_INVALID';

  constructor() {
    super('The media path context is invalid.');
    this.name = 'MediaPathResolutionError';
  }
}

type UnknownRecord = Record<string, unknown>;
type TemplateValues = Record<string, string>;

const PURPOSE_CONFIG_KEYS = ['folderTemplate', 'fileNaming', 'visibility'] as const;
const FILE_NAMING_KEYS = ['singleImage', 'multipleImages'] as const;
const LEGACY_CONFIG_KEYS = [
  'designedProductFolderTemplate',
  'designedProductStorageKeyTemplate',
  'designedVariantStorageKeyTemplate',
] as const;
const TEMPLATE_TOKEN_PATTERN = /\{([^{}]+)\}/g;
const SAFE_SEGMENT_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const SAFE_NAMESPACE_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: UnknownRecord, expected: readonly string[]): boolean {
  const keys = Object.keys(value);
  return keys.length === expected.length && keys.every((key) => expected.includes(key));
}

function templateTokens(template: string): string[] {
  const tokens = [...template.matchAll(TEMPLATE_TOKEN_PATTERN)].map((match) => match[1] ?? '');
  if (/[{}]/.test(template.replace(TEMPLATE_TOKEN_PATTERN, ''))) throw new MediaPathConfigurationError();
  return tokens;
}

function validateTemplate(
  value: unknown,
  allowedTokens: readonly string[],
  pathTemplate: boolean,
): value is string {
  if (
    typeof value !== 'string' ||
    value.length < 1 ||
    value.length > 512 ||
    value.startsWith('/') ||
    value.endsWith('/') ||
    value.includes('\\') ||
    value.includes('%') ||
    value.includes('?') ||
    value.includes('#')
  ) {
    return false;
  }

  const tokens = templateTokens(value);
  if (tokens.some((token) => !allowedTokens.includes(token))) return false;
  const segments = value.split('/');
  if (!pathTemplate && segments.length !== 1) return false;
  return segments.every((segment) => {
    if (!segment || segment === '.' || segment === '..') return false;
    if (segment.includes('{prefix}') && segment !== '{prefix}') return false;
    const literal = segment.replace(TEMPLATE_TOKEN_PATTERN, '');
    return /^[A-Za-z0-9_-]*$/.test(literal);
  });
}

function requiredTemplate(value: unknown, tokens: readonly string[], pathTemplate: boolean): string {
  if (!validateTemplate(value, tokens, pathTemplate)) throw new MediaPathConfigurationError();
  return value;
}

function parsePurposeConfiguration(
  value: unknown,
  purpose: MediaPathPurpose,
): MediaPathPurposeConfiguration {
  if (!isRecord(value) || !hasExactKeys(value, PURPOSE_CONFIG_KEYS)) throw new MediaPathConfigurationError();
  const folderTokens: Record<MediaPathPurpose, readonly string[]> = {
    designed: ['productId'],
    custom: ['MMDDYYYY'],
    blog: ['postId'],
    'web-content': ['section'],
  };
  const requiredFolderToken: Record<MediaPathPurpose, string> = {
    designed: 'productId',
    custom: 'MMDDYYYY',
    blog: 'postId',
    'web-content': 'section',
  };
  const fileTokens: Record<MediaPathPurpose, readonly string[]> = {
    designed: ['mediaId', 'sequence:2'],
    custom: ['orderCode', 'sequence:2'],
    blog: ['mediaId', 'sequence:2'],
    'web-content': ['mediaId', 'sequence:2'],
  };
  const requiredFileToken: Record<MediaPathPurpose, string> = {
    designed: 'mediaId',
    custom: 'orderCode',
    blog: 'mediaId',
    'web-content': 'mediaId',
  };
  const expectedVisibility: Record<MediaPathPurpose, MediaPathVisibility> = {
    designed: 'public',
    custom: 'authenticated',
    blog: 'public',
    'web-content': 'public',
  };
  const folderTemplate = requiredTemplate(value.folderTemplate, folderTokens[purpose], true);
  const fileNaming = value.fileNaming;
  if (!isRecord(fileNaming) || !hasExactKeys(fileNaming, FILE_NAMING_KEYS)) throw new MediaPathConfigurationError();
  const singleImage = requiredTemplate(fileNaming.singleImage, fileTokens[purpose], false);
  const multipleImages = requiredTemplate(fileNaming.multipleImages, fileTokens[purpose], false);
  const singleTokens = templateTokens(singleImage);
  const multipleTokens = templateTokens(multipleImages);
  if (
    !templateTokens(folderTemplate).includes(requiredFolderToken[purpose]) ||
    !singleTokens.includes(requiredFileToken[purpose]) ||
    singleTokens.includes('sequence:2') ||
    !multipleTokens.includes(requiredFileToken[purpose]) ||
    !multipleTokens.includes('sequence:2') ||
    value.visibility !== expectedVisibility[purpose]
  ) {
    throw new MediaPathConfigurationError();
  }

  return {
    folderTemplate,
    fileNaming: { singleImage, multipleImages },
    visibility: expectedVisibility[purpose],
  };
}

export function parseMediaPathConfiguration(value: unknown): MediaPathConfiguration {
  if (!isRecord(value) || !hasExactKeys(value, ['version', 'prefixTemplate', 'timeZone', 'overwrite', 'purposes', 'legacy'])) {
    throw new MediaPathConfigurationError();
  }
  if (value.version !== 1 || value.timeZone !== 'Asia/Ho_Chi_Minh' || value.overwrite !== false) {
    throw new MediaPathConfigurationError();
  }

  const prefixTemplate = requiredTemplate(value.prefixTemplate, ['namespace'], true);
  const prefixTokens = templateTokens(prefixTemplate);
  if (
    prefixTemplate !== 'pod-commerce/{namespace}' ||
    prefixTokens.length !== 1 ||
    prefixTokens[0] !== 'namespace'
  ) {
    throw new MediaPathConfigurationError();
  }

  const rawPurposes = value.purposes;
  if (!isRecord(rawPurposes) || !hasExactKeys(rawPurposes, MEDIA_PATH_PURPOSES)) throw new MediaPathConfigurationError();
  const purposes = Object.fromEntries(MEDIA_PATH_PURPOSES.map((purpose) => [
    purpose,
    parsePurposeConfiguration(rawPurposes[purpose], purpose),
  ])) as Record<MediaPathPurpose, MediaPathPurposeConfiguration>;

  const legacy = value.legacy;
  if (!isRecord(legacy) || !hasExactKeys(legacy, LEGACY_CONFIG_KEYS)) throw new MediaPathConfigurationError();
  const parsedLegacy = {
    designedProductFolderTemplate: requiredTemplate(legacy.designedProductFolderTemplate, ['namespace', 'productId'], true),
    designedProductStorageKeyTemplate: requiredTemplate(legacy.designedProductStorageKeyTemplate, ['namespace', 'productId', 'mediaId'], true),
    designedVariantStorageKeyTemplate: requiredTemplate(legacy.designedVariantStorageKeyTemplate, ['namespace', 'productId', 'variantId', 'mediaId'], true),
  };
  if (
    !['namespace', 'productId'].every((token) => templateTokens(parsedLegacy.designedProductFolderTemplate).includes(token)) ||
    !['namespace', 'productId', 'mediaId'].every((token) => templateTokens(parsedLegacy.designedProductStorageKeyTemplate).includes(token)) ||
    !['namespace', 'productId', 'variantId', 'mediaId'].every((token) => templateTokens(parsedLegacy.designedVariantStorageKeyTemplate).includes(token))
  ) {
    throw new MediaPathConfigurationError();
  }

  return {
    version: 1,
    prefixTemplate,
    timeZone: 'Asia/Ho_Chi_Minh',
    overwrite: false,
    purposes,
    legacy: parsedLegacy,
  };
}

function assertSafeSegment(value: string): string {
  if (!SAFE_SEGMENT_PATTERN.test(value) || value === '.' || value === '..') throw new MediaPathResolutionError();
  return value;
}

function renderTemplate(template: string, values: TemplateValues): string {
  const rendered = template.replace(TEMPLATE_TOKEN_PATTERN, (_match, token: string) => {
    if (!Object.prototype.hasOwnProperty.call(values, token)) throw new MediaPathResolutionError();
    const replacement = values[token];
    if (replacement === undefined) throw new MediaPathResolutionError();
    return token === 'prefix' ? replacement : assertSafeSegment(replacement);
  });
  if (/[{}]/.test(rendered)) throw new MediaPathResolutionError();
  return rendered;
}

function assertSafePath(value: string): string {
  const segments = value.split('/');
  if (segments.some((segment) => !SAFE_SEGMENT_PATTERN.test(segment) || segment === '.' || segment === '..')) {
    throw new MediaPathResolutionError();
  }
  return value;
}

function formatOrderDate(value: unknown, timeZone: string): string {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) throw new MediaPathResolutionError();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
  }).formatToParts(value);
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;
  const year = parts.find((part) => part.type === 'year')?.value;
  if (!month || !day || !year) throw new MediaPathResolutionError();
  return `${month}${day}${year}`;
}

function exactContextKeys(value: UnknownRecord, required: readonly string[]): boolean {
  return hasExactKeys(value, required);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function captureTemplateToken(
  template: string,
  values: TemplateValues,
  captureToken: string,
  source: string,
): string | undefined {
  let pattern = '^';
  let offset = 0;
  for (const match of template.matchAll(TEMPLATE_TOKEN_PATTERN)) {
    const index = match.index;
    const token = match[1] ?? '';
    pattern += escapeRegExp(template.slice(offset, index));
    if (token === captureToken) {
      pattern += `(?<${captureToken}>[A-Za-z0-9_-]{1,128})`;
    } else {
      const value = values[token];
      if (value === undefined) return undefined;
      pattern += escapeRegExp(value);
    }
    offset = index + match[0].length;
  }
  pattern += escapeRegExp(template.slice(offset));
  const match = new RegExp(`${pattern}$`).exec(source);
  return match?.groups?.[captureToken];
}

export class MediaPathResolver {
  private readonly configuration: MediaPathConfiguration;

  constructor(configuration: unknown) {
    this.configuration = parseMediaPathConfiguration(configuration);
  }

  resolve(input: MediaPathResolveInput): ResolvedMediaPath {
    const context = input as unknown as UnknownRecord;
    if (!isRecord(context) || !MEDIA_PATH_PURPOSES.includes(context.purpose as MediaPathPurpose)) {
      throw new MediaPathResolutionError();
    }
    const purpose = context.purpose as MediaPathPurpose;
    const namespace = context.namespace;
    if (typeof namespace !== 'string' || !SAFE_NAMESPACE_PATTERN.test(namespace)) throw new MediaPathResolutionError();
    let allowedKeys: readonly string[];
    let values: TemplateValues = { namespace };
    let useMultipleImageName = false;

    switch (purpose) {
      case 'designed':
        allowedKeys = ['purpose', 'namespace', 'productId', 'mediaId'];
        if (typeof context.productId !== 'string' || typeof context.mediaId !== 'string') throw new MediaPathResolutionError();
        values = { ...values, productId: assertSafeSegment(context.productId), mediaId: assertSafeSegment(context.mediaId) };
        break;
      case 'custom':
        allowedKeys = ['purpose', 'namespace', 'orderCode', 'orderCreatedAt', 'imageCount', 'imageNumber'];
        if (
          typeof context.orderCode !== 'string' ||
          typeof context.imageCount !== 'number' || !Number.isInteger(context.imageCount) || context.imageCount < 1 ||
          typeof context.imageNumber !== 'number' || !Number.isInteger(context.imageNumber) || context.imageNumber < 1 || context.imageNumber > context.imageCount
        ) {
          throw new MediaPathResolutionError();
        }
        values = {
          ...values,
          orderCode: assertSafeSegment(context.orderCode),
          MMDDYYYY: formatOrderDate(context.orderCreatedAt, this.configuration.timeZone),
          'sequence:2': String(context.imageNumber).padStart(2, '0'),
        };
        useMultipleImageName = context.imageCount > 1;
        break;
      case 'blog':
        allowedKeys = ['purpose', 'namespace', 'postId', 'mediaId'];
        if (typeof context.postId !== 'string' || typeof context.mediaId !== 'string') throw new MediaPathResolutionError();
        values = { ...values, postId: assertSafeSegment(context.postId), mediaId: assertSafeSegment(context.mediaId) };
        break;
      case 'web-content':
        allowedKeys = ['purpose', 'namespace', 'section', 'mediaId'];
        if (typeof context.section !== 'string' || typeof context.mediaId !== 'string') throw new MediaPathResolutionError();
        values = { ...values, section: assertSafeSegment(context.section), mediaId: assertSafeSegment(context.mediaId) };
        break;
      default:
        throw new MediaPathResolutionError();
    }
    if (!exactContextKeys(context, allowedKeys)) throw new MediaPathResolutionError();

    const prefix = renderTemplate(this.configuration.prefixTemplate, values);
    const purposeConfig = this.configuration.purposes[purpose];
    const folder = renderTemplate(purposeConfig.folderTemplate, values);
    const assetFolder = assertSafePath(`${prefix}/${folder}`);
    const fileTemplate = useMultipleImageName
      ? purposeConfig.fileNaming.multipleImages
      : purposeConfig.fileNaming.singleImage;
    const fileName = renderTemplate(fileTemplate, values);
    const publicId = assertSafePath(`${assetFolder}/${fileName}`);

    return {
      purpose,
      assetFolder,
      publicId,
      storageKey: publicId,
      visibility: purposeConfig.visibility,
      overwrite: this.configuration.overwrite,
    };
  }

  legacyDesignedStorageKeyPrefix(namespace: string, productId: string): string {
    if (!SAFE_NAMESPACE_PATTERN.test(namespace)) throw new MediaPathResolutionError();
    const prefix = renderTemplate(this.configuration.legacy.designedProductFolderTemplate, {
      namespace,
      productId: assertSafeSegment(productId),
    });
    return `${assertSafePath(prefix)}/`;
  }

  parseLegacyDesignedTarget(
    storageKey: string,
    input: { namespace: string; productId: string; mediaId: string },
  ): LegacyDesignedTarget | undefined {
    if (!SAFE_NAMESPACE_PATTERN.test(input.namespace)) return undefined;
    let values: TemplateValues;
    try {
      values = {
        namespace: input.namespace,
        productId: assertSafeSegment(input.productId),
        mediaId: assertSafeSegment(input.mediaId),
      };
    } catch {
      return undefined;
    }

    const productStorageKey = renderTemplate(this.configuration.legacy.designedProductStorageKeyTemplate, values);
    if (storageKey === productStorageKey) {
      return { productId: input.productId, variantId: null, mediaId: input.mediaId };
    }
    const variantId = captureTemplateToken(
      this.configuration.legacy.designedVariantStorageKeyTemplate,
      values,
      'variantId',
      storageKey,
    );
    return variantId
      ? { productId: input.productId, variantId, mediaId: input.mediaId }
      : undefined;
  }
}
