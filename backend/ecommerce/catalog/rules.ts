import type { JsonObject, JsonValue } from '../../core/database/schema/shared.js';
import { createVariantKey } from '../../core/shared/variant-key.js';
import { DomainError } from '../../core/shared/domain-error.js';
import type { ProductMetadataRow } from '../../core/repositories/catalog-store.js';
import { canonicalStockIdentityKey, normalizeStockIdentityValue } from '../../core/shared/stock-identity-key.js';

export type MetadataDataType = 'text' | 'number' | 'boolean' | 'select' | 'multi_select';
export type ProductTypeAttributeRole = 'descriptive' | 'stock_identity' | 'customer_selectable';
export interface ProductTypeAttributeRule {
  code: string;
  required: boolean;
  roles: ProductTypeAttributeRole[];
}
export interface DefaultMetadataConfig {
  schemaVersion: 1 | 2;
  fields: string[];
  attributes: ProductTypeAttributeRule[];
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
  precision?: number;
  minLength?: number;
  maxLength?: number;
  options?: MetadataOption[];
}
export interface ProductOption {
  code: string;
  label: string;
  values: string[];
  valueLabels?: Record<string, string>;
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

function decimalPlaces(value: number): number {
  const [coefficient = '', exponentText] = value.toString().toLowerCase().split('e');
  const fractionLength = coefficient.split('.')[1]?.length ?? 0;
  return Math.max(0, fractionLength - Number(exponentText ?? 0));
}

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
    const fields = [...value] as string[];
    return { schemaVersion: 1, fields, attributes: fields.map((code) => ({ code, required: false, roles: ['descriptive'] })) };
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const record = value as JsonObject;
    if (Object.keys(record).length === 0) return { schemaVersion: 1, fields: [], attributes: [] };
    if (
      record.schemaVersion === 1 &&
      Array.isArray(record.fields) &&
      record.fields.every((field) => typeof field === 'string')
    ) {
      const fields = [...record.fields] as string[];
      return { schemaVersion: 1, fields, attributes: fields.map((code) => ({ code, required: false, roles: ['descriptive'] })) };
    }
    if (record.schemaVersion === 2 && Array.isArray(record.attributes)) {
      const attributes: ProductTypeAttributeRule[] = [];
      for (const item of record.attributes) {
        if (!isObject(item) || typeof item.code !== 'string' || typeof item.required !== 'boolean' || !Array.isArray(item.roles)) {
          invalid('Each product type attribute needs a code, required flag and roles.');
        }
        const roles = item.roles;
        if (!roles.length || roles.some((role) => !['descriptive', 'stock_identity', 'customer_selectable'].includes(String(role)))) {
          invalid(`Product type attribute “${item.code}” has an unsupported role.`);
        }
        if (new Set(roles).size !== roles.length) invalid(`Product type attribute “${item.code}” has duplicate roles.`);
        attributes.push({ code: validateCode(item.code, 'Metadata code'), required: item.required, roles: [...roles] as ProductTypeAttributeRole[] });
      }
      if (new Set(attributes.map(({ code }) => code)).size !== attributes.length) invalid('Product type attributes must be unique.');
      return { schemaVersion: 2, fields: attributes.map(({ code }) => code), attributes };
    }
  }
  invalid('defaultMetadata must use schemaVersion 1 fields or schemaVersion 2 attributes.');
}

export function serializeDefaultMetadata(value: DefaultMetadataConfig): JsonObject {
  return value.schemaVersion === 1
    ? { schemaVersion: 1, fields: value.fields }
    : { schemaVersion: 2, attributes: value.attributes.map((attribute) => ({ ...attribute, roles: [...attribute.roles] })) };
}

export function metadataConfigIsRequired(definition: ProductMetadataRow, rule?: ProductTypeAttributeRule): boolean {
  const config = validateMetadataConfig(definition.dataType as MetadataDataType, definition.config);
  return Boolean(config.required || rule?.required);
}

export function stockIdentityAttributes(value: DefaultMetadataConfig): ProductTypeAttributeRule[] {
  return value.attributes.filter(({ roles }) => roles.includes('stock_identity'));
}

export function customerSelectableAttributes(value: DefaultMetadataConfig): ProductTypeAttributeRule[] {
  return value.attributes.filter(({ roles }) => roles.includes('customer_selectable'));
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
    let valueLabels: Record<string, string> | undefined;
    if (item.valueLabels !== undefined) {
      if (!isObject(item.valueLabels)) invalid(`Option “${code}” value labels must be an object.`);
      valueLabels = {};
      for (const [choice, label] of Object.entries(item.valueLabels)) {
        if (!values.includes(choice) || typeof label !== 'string' || !label.trim() || label.length > 160) {
          invalid(`Option “${code}” contains an invalid value label.`);
        }
        valueLabels[choice] = label.trim();
      }
    }
    options.push({
      code,
      label: item.label.trim(),
      values: [...values] as string[],
      ...(valueLabels ? { valueLabels } : {}),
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
    number: ['schemaVersion', 'required', 'unit', 'min', 'max', 'step', 'precision'],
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
    if (config.precision !== undefined && (!Number.isInteger(config.precision) || config.precision < 0 || config.precision > 12)) invalid('precision must be a whole number from 0 to 12.');
    if (config.precision !== undefined) {
      for (const key of ['min', 'max', 'step'] as const) {
        if (config[key] !== undefined && decimalPlaces(config[key]!) > config.precision) invalid(`${key} cannot require more decimal places than precision.`);
      }
    }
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
  const identityCount = stockIdentityAttributes(normalized).length;
  if (normalized.schemaVersion === 2 && identityCount === 0) invalid('A version 2 product type must define at least one stock identity attribute.');
  for (const rule of normalized.attributes) {
    const code = rule.code;
    validateCode(code, 'Metadata code');
    const definition = byCode.get(code);
    if (!definition || !definition.isActive) invalid(`Metadata definition “${code}” is missing or inactive.`);
    if (rule.roles.includes('customer_selectable') && !rule.roles.includes('stock_identity')) {
      invalid(`Customer selectable attribute “${code}” must also identify the physical blank.`);
    }
    if (rule.roles.includes('customer_selectable') && definition.dataType === 'multi_select') {
      invalid(`Customer selectable attribute “${code}” must resolve to one value per variant.`);
    }
    if (rule.roles.includes('stock_identity') && !metadataConfigIsRequired(definition, rule)) {
      invalid(`Stock identity attribute “${code}” must be required so every physical blank has a complete identity.`);
    }
    if (rule.roles.includes('stock_identity') && definition.dataType === 'multi_select') {
      invalid(`Stock identity attribute “${code}” must resolve to one canonical value.`);
    }
    if (rule.roles.includes('stock_identity') && definition.dataType === 'number') {
      const config = validateMetadataConfig(definition.dataType, definition.config);
      if (!config.unit?.trim() || config.precision === undefined) {
        invalid(`Numeric stock identity attribute “${code}” needs a canonical unit and explicit decimal precision.`);
      }
    }
  }
  return normalized;
}

export function descriptiveProductMetadata(value: DefaultMetadataConfig): DefaultMetadataConfig {
  // Physical identity belongs to Inventory even when an older Product Type also
  // marked the field as descriptive. Keep that legacy role in the stored Type
  // configuration, but do not treat it as a Product-owned value.
  const attributes = value.attributes.filter(({ roles }) =>
    roles.includes('descriptive') && !roles.includes('stock_identity'),
  );
  return { schemaVersion: value.schemaVersion, fields: attributes.map(({ code }) => code), attributes };
}

export function projectProductMetadataToOwnedFields(values: JsonObject, defaults: DefaultMetadataConfig): JsonObject {
  const owned = new Set(defaults.fields);
  return Object.fromEntries(Object.entries(values).filter(([code]) => owned.has(code)));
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
  const rules = new Map(defaultMetadata.attributes.map((rule) => [rule.code, rule]));
  const result: ProductMetadata = {};
  for (const code of defaultMetadata.fields) {
    const definition = byCode.get(code);
    if (!definition) invalid(`Metadata definition “${code}” is not available.`);
    const config = validateMetadataConfig(definition.dataType as MetadataDataType, definition.config);
    const value = values[code];
    if (value === undefined || value === '') {
      if (metadataConfigIsRequired(definition, rules.get(code))) invalid(`Metadata “${definition.name}” is required.`);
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
        if (config.precision !== undefined) {
          const factor = 10 ** config.precision;
          const rounded = Math.round(value * factor) / factor;
          if (Math.abs(value - rounded) > Number.EPSILON * Math.max(1, Math.abs(value)) * 8) {
            invalid(`Metadata “${definition.name}” must use at most ${config.precision} decimal places.`);
          }
        }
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

export function validateInventorySpecifications(
  values: JsonObject,
  defaultMetadata: DefaultMetadataConfig,
  definitions: ProductMetadataRow[],
): ProductMetadata {
  if (defaultMetadata.schemaVersion !== 2 || stockIdentityAttributes(defaultMetadata).length === 0) {
    invalid('This product type does not define physical stock identity attributes.');
  }
  return validateProductMetadata(values, defaultMetadata, definitions);
}

export function buildStockIdentity(
  productTypeId: string,
  defaultMetadata: DefaultMetadataConfig,
  definitions: ProductMetadataRow[],
  specifications: JsonObject,
): { specifications: JsonObject; identityKey: string } {
  const normalized = validateInventorySpecifications(specifications, defaultMetadata, definitions);
  const byCode = new Map(definitions.map((definition) => [definition.code, definition]));
  const components = stockIdentityAttributes(defaultMetadata).map((rule) => {
    const definition = byCode.get(rule.code);
    if (!definition) invalid(`Metadata definition “${rule.code}” is not available.`);
    const value = normalized[rule.code];
    if (value === undefined) invalid(`Metadata “${definition.name}” is required for stock identity.`);
    const config = validateMetadataConfig(definition.dataType as MetadataDataType, definition.config);
    const unit = config.unit ?? '';
    let identityValue: string | number | boolean;
    try {
      identityValue = normalizeStockIdentityValue(value, definition.dataType, config.precision);
    } catch {
      invalid(`Metadata “${definition.name}” cannot form a stock identity.`);
    }
    return { code: rule.code, dataType: definition.dataType, unit, value: identityValue };
  });
  return { specifications: normalized as JsonObject, identityKey: canonicalStockIdentityKey(productTypeId, components) };
}

export function deriveCustomerOptionValues(
  specifications: JsonObject,
  defaultMetadata: DefaultMetadataConfig,
  definitions: ProductMetadataRow[],
): VariantOptionValues {
  const byCode = new Map(definitions.map((definition) => [definition.code, definition]));
  const values: VariantOptionValues = {};
  for (const rule of customerSelectableAttributes(defaultMetadata)) {
    const definition = byCode.get(rule.code);
    const value = specifications[rule.code];
    if (!definition || value === undefined) invalid(`Inventory item is missing customer option “${rule.code}”.`);
    if (Array.isArray(value) || (typeof value === 'object' && value !== null)) invalid(`Customer option “${rule.code}” must be a single value.`);
    values[rule.code] = String(value);
  }
  return values;
}

export function deriveProductOptionConfig(
  defaultMetadata: DefaultMetadataConfig,
  definitions: ProductMetadataRow[],
  variantValues: VariantOptionValues[],
): ProductOptionConfig {
  const byCode = new Map(definitions.map((definition) => [definition.code, definition]));
  const options: ProductOption[] = [];
  for (const rule of customerSelectableAttributes(defaultMetadata)) {
    const definition = byCode.get(rule.code);
    if (!definition) invalid(`Metadata definition “${rule.code}” is not available.`);
    const config = validateMetadataConfig(definition.dataType as MetadataDataType, definition.config);
    const values = [...new Set(variantValues.map((variant) => variant[rule.code]).filter((value): value is string => value !== undefined))].sort((left, right) => left.localeCompare(right, 'en'));
    options.push({
      code: rule.code,
      label: definition.name,
      values,
      valueLabels: Object.fromEntries(values.map((value) => [value, config.options?.find((option) => option.value === value)?.label ?? `${value}${config.unit ? ` ${config.unit}` : ''}`])),
      required: true,
    });
  }
  return { schemaVersion: 1, options };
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
