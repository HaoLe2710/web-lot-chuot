import type { JsonObject, JsonValue } from '../../core/database/schema/shared.js';
import { createVariantKey } from '../../core/shared/variant-key.js';
import { DomainError } from '../../core/shared/domain-error.js';
import type { ProductMetadataRow } from '../../core/repositories/catalog-store.js';

export type MetadataDataType = 'text' | 'number' | 'boolean' | 'select' | 'multi_select';
export interface DefaultMetadataConfig {
  schemaVersion: 1;
  fields: string[];
}
export interface MetadataOption {
  value: string;
  label: string;
}
export interface MetadataConfig {
  schemaVersion: 1;
  required?: boolean;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  minLength?: number;
  maxLength?: number;
  options?: MetadataOption[];
}
export interface ProductOption {
  code: string;
  label: string;
  values: string[];
  required?: boolean;
}
export interface ProductOptionConfig {
  schemaVersion: 1;
  options: ProductOption[];
}
export type ProductMetadata = Record<string, string | number | boolean | string[]>;
export type VariantOptionValues = Record<string, string>;
export interface OpaquePrintConfig {
  schemaVersion: 1;
  notes?: string;
}

const CODE_PATTERN = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function invalid(message: string, code = 'INVALID_CATALOG_VALUE', status = 400): never {
  throw new DomainError(status, code, status === 422 ? 'Unprocessable Content' : 'Bad Request', message);
}

export function conflict(message: string, code = 'CATALOG_CONFLICT'): never {
  throw new DomainError(409, code, 'Conflict', message);
}

export function notFound(resource: string): never {
  throw new DomainError(404, 'NOT_FOUND', 'Not Found', `${resource} was not found.`);
}

export function validateCode(value: string, label: string): string {
  const normalized = value.trim();
  if (normalized.length > 64 || !CODE_PATTERN.test(normalized)) {
    invalid(`${label} must use lowercase letters, numbers and underscores, and start with a letter.`);
  }
  return normalized;
}

export function validateSlug(value: string, label = 'Slug'): string {
  const normalized = value.trim();
  if (normalized.length > 240 || !SLUG_PATTERN.test(normalized)) {
    invalid(`${label} must use lowercase letters, numbers and single hyphens.`);
  }
  return normalized;
}

export function normalizeDefaultMetadata(value: JsonValue): DefaultMetadataConfig {
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    return { schemaVersion: 1, fields: [...value] };
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const record = value as JsonObject;
    if (Object.keys(record).length === 0) return { schemaVersion: 1, fields: [] };
    if (
      record.schemaVersion === 1 &&
      Array.isArray(record.fields) &&
      record.fields.every((field) => typeof field === 'string')
    ) {
      return { schemaVersion: 1, fields: [...record.fields] as string[] };
    }
  }
  invalid('defaultMetadata must be a version 1 object with a fields array.');
}

export function normalizeOptionConfig(value: JsonObject): ProductOptionConfig {
  if (Object.keys(value).length === 0) return { schemaVersion: 1, options: [] };
  if (value.schemaVersion !== 1 || !Array.isArray(value.options)) {
    invalid('optionConfig must use schemaVersion 1 and contain an options array.');
  }
  const options: ProductOption[] = [];
  const seen = new Set<string>();
  for (const item of value.options) {
    if (!isObject(item) || typeof item.code !== 'string' || typeof item.label !== 'string' || !Array.isArray(item.values)) {
      invalid('Every optionConfig entry needs a code, label and values array.');
    }
    const code = validateCode(item.code, 'Option code');
    if (seen.has(code)) invalid(`Option code “${code}” appears more than once.`);
    seen.add(code);
    const values = item.values;
    if (values.some((entry) => typeof entry !== 'string' || entry.trim() === '' || entry.length > 120)) {
      invalid(`Option “${code}” must contain non-empty values up to 120 characters.`);
    }
    if (new Set(values).size !== values.length) invalid(`Option “${code}” contains duplicate values.`);
    if (item.required !== undefined && typeof item.required !== 'boolean') invalid(`Option “${code}” required must be a boolean.`);
    options.push({
      code,
      label: item.label.trim(),
      values: [...values] as string[],
      ...(typeof item.required === 'boolean' ? { required: item.required } : {}),
    });
  }
  return { schemaVersion: 1, options };
}

export function validateMetadataConfig(dataType: MetadataDataType, configValue: unknown): MetadataConfig {
  if (isObject(configValue) && Object.keys(configValue).length === 0) {
    return { schemaVersion: 1 };
  }
  if (!isObject(configValue) || configValue.schemaVersion !== 1) {
    invalid('Metadata config must use schemaVersion 1.');
  }
  const config = configValue as unknown as MetadataConfig;
  const allowedByType: Record<MetadataDataType, string[]> = {
    text: ['schemaVersion', 'required', 'unit', 'minLength', 'maxLength'],
    number: ['schemaVersion', 'required', 'unit', 'min', 'max', 'step'],
    boolean: ['schemaVersion', 'required'],
    select: ['schemaVersion', 'required', 'options'],
    multi_select: ['schemaVersion', 'required', 'options'],
  };
  const unsupported = Object.keys(config).find((key) => !allowedByType[dataType].includes(key));
  if (unsupported) invalid(`Metadata config field “${unsupported}” is not valid for ${dataType}.`);
  if (config.required !== undefined && typeof config.required !== 'boolean') invalid('Metadata required must be a boolean.');
  if (config.unit !== undefined && (typeof config.unit !== 'string' || config.unit.trim().length > 24)) invalid('Metadata unit must be a short string.');
  if (dataType === 'text') {
    if (config.minLength !== undefined && (!Number.isInteger(config.minLength) || config.minLength < 0)) invalid('minLength must be a non-negative integer.');
    if (config.maxLength !== undefined && (!Number.isInteger(config.maxLength) || config.maxLength < 1 || config.maxLength > 5000)) invalid('maxLength must be an integer from 1 to 5000.');
    if (config.minLength !== undefined && config.maxLength !== undefined && config.minLength > config.maxLength) invalid('minLength cannot exceed maxLength.');
  }
  if (dataType === 'number') {
    for (const key of ['min', 'max', 'step'] as const) {
      const value = config[key];
      if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value))) invalid(`${key} must be a finite number.`);
    }
    if (config.min !== undefined && config.max !== undefined && config.min > config.max) invalid('min cannot exceed max.');
    if (config.step !== undefined && config.step <= 0) invalid('step must be greater than zero.');
  }
  if (dataType === 'select' || dataType === 'multi_select') {
    if (!Array.isArray(config.options) || config.options.length === 0) invalid(`${dataType} metadata needs at least one allowed option.`);
    const values = config.options.map((option) => {
      if (!isObject(option) || typeof option.value !== 'string' || typeof option.label !== 'string') invalid('Each allowed option needs a value and label.');
      if (!option.value.trim() || option.value.length > 120 || !option.label.trim() || option.label.length > 160) invalid('Allowed values and labels must be non-empty and within their length limits.');
      return option.value;
    });
    if (new Set(values).size !== values.length) invalid('Allowed metadata values must be unique.');
  }
  return config;
}

export function validateDefaultMetadata(value: JsonValue, metadata: ProductMetadataRow[]): DefaultMetadataConfig {
  const normalized = normalizeDefaultMetadata(value);
  if (new Set(normalized.fields).size !== normalized.fields.length) invalid('defaultMetadata fields must be unique.');
  const byCode = new Map(metadata.map((entry) => [entry.code, entry]));
  for (const code of normalized.fields) {
    validateCode(code, 'Metadata code');
    const definition = byCode.get(code);
    if (!definition || !definition.isActive) invalid(`Metadata definition “${code}” is missing or inactive.`);
  }
  return normalized;
}

export function validateProductMetadata(
  values: JsonObject,
  defaultMetadata: DefaultMetadataConfig,
  definitions: ProductMetadataRow[],
): ProductMetadata {
  const allowed = new Set(defaultMetadata.fields);
  const extra = Object.keys(values).find((code) => !allowed.has(code));
  if (extra) invalid(`Metadata field “${extra}” is not configured for this product type.`);
  const byCode = new Map(definitions.map((entry) => [entry.code, entry]));
  const result: ProductMetadata = {};
  for (const code of defaultMetadata.fields) {
    const definition = byCode.get(code);
    if (!definition) invalid(`Metadata definition “${code}” is not available.`);
    const config = validateMetadataConfig(definition.dataType as MetadataDataType, definition.config);
    const value = values[code];
    if (value === undefined || value === '') {
      if (config.required) invalid(`Metadata “${definition.name}” is required.`);
      continue;
    }
    switch (definition.dataType) {
      case 'text':
        if (typeof value !== 'string') invalid(`Metadata “${definition.name}” must be text.`);
        if (config.minLength !== undefined && value.length < config.minLength) invalid(`Metadata “${definition.name}” is too short.`);
        if (config.maxLength !== undefined && value.length > config.maxLength) invalid(`Metadata “${definition.name}” is too long.`);
        result[code] = value;
        break;
      case 'number':
        if (typeof value !== 'number' || !Number.isFinite(value)) invalid(`Metadata “${definition.name}” must be a finite number.`);
        if (config.min !== undefined && value < config.min) invalid(`Metadata “${definition.name}” is below its minimum.`);
        if (config.max !== undefined && value > config.max) invalid(`Metadata “${definition.name}” is above its maximum.`);
        if (config.step !== undefined && Math.abs(value / config.step - Math.round(value / config.step)) > 1e-8) invalid(`Metadata “${definition.name}” must use steps of ${config.step}.`);
        result[code] = value;
        break;
      case 'boolean':
        if (typeof value !== 'boolean') invalid(`Metadata “${definition.name}” must be true or false.`);
        result[code] = value;
        break;
      case 'select': {
        if (typeof value !== 'string') invalid(`Metadata “${definition.name}” must be one allowed value.`);
        const options = config.options ?? [];
        if (!options.some((option) => option.value === value)) invalid(`Metadata “${definition.name}” contains an unsupported value.`);
        result[code] = value;
        break;
      }
      case 'multi_select': {
        if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) invalid(`Metadata “${definition.name}” must be a list of allowed values.`);
        const options = new Set((config.options ?? []).map((option) => option.value));
        if (new Set(value).size !== value.length || value.some((entry) => !options.has(entry as string))) invalid(`Metadata “${definition.name}” contains duplicate or unsupported values.`);
        result[code] = [...value] as string[];
        break;
      }
      default:
        invalid(`Metadata “${definition.name}” has an unsupported data type.`);
    }
  }
  return result;
}

export function validateOptionValues(value: JsonObject, configValue: JsonObject): { values: VariantOptionValues; key: string } {
  const config = normalizeOptionConfig(configValue);
  const allowed = new Set(config.options.map(({ code }) => code));
  const extra = Object.keys(value).find((code) => !allowed.has(code));
  if (extra) invalid(`Variant option “${extra}” is not configured for this product.`);
  const values: VariantOptionValues = {};
  for (const option of config.options) {
    const choice = value[option.code];
    if (choice === undefined || choice === '') {
      if (option.required) invalid(`Variant option “${option.label}” is required.`);
      continue;
    }
    if (typeof choice !== 'string' || !option.values.includes(choice)) invalid(`Variant option “${option.label}” contains an unsupported value.`);
    values[option.code] = choice;
  }
  return { values, key: createVariantKey(values) };
}

export function normalizeVndPrice(value: string): string {
  const normalized = value.trim();
  const match = /^(0|[1-9]\d{0,15})(?:\.(\d{1,2}))?$/.exec(normalized);
  if (!match) invalid('Price must be a non-negative decimal string with at most two decimal places.');
  const fraction = (match[2] ?? '').padEnd(2, '0');
  if (fraction !== '00') invalid('VND prices must be whole đồng values.');
  return `${match[1]}.${fraction}`;
}

export function validatePrintConfig(value: JsonObject | null): OpaquePrintConfig | null {
  if (value === null) return null;
  if (value.schemaVersion !== 1 || Object.keys(value).some((key) => key !== 'schemaVersion' && key !== 'notes')) {
    invalid('printConfig currently accepts only schemaVersion 1 and optional notes; production print specifications are not configured.');
  }
  if (value.notes !== undefined && (typeof value.notes !== 'string' || value.notes.length > 1000)) invalid('printConfig notes must be at most 1000 characters.');
  return { schemaVersion: 1, ...(typeof value.notes === 'string' ? { notes: value.notes } : {}) };
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
