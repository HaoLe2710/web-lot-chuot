import type { PublicProduct } from '@pod/global';

export type OptionSelections = Record<string, string>;

export function matchesSelections(variant: PublicProduct['variants'][number], selections: OptionSelections, omitCode?: string): boolean {
  return Object.entries(selections).every(([code, value]) => code === omitCode || variant.optionValues[code] === value);
}

export function valueAvailability(product: PublicProduct, selections: OptionSelections, code: string, value: string): { exists: boolean; active: boolean } {
  const matches = product.variants.filter((variant) => variant.optionValues[code] === value && matchesSelections(variant, selections, code));
  return { exists: matches.length > 0, active: matches.some((variant) => variant.status === 'ACTIVE') };
}

export function matchSelectedVariant(product: PublicProduct, selections: OptionSelections): PublicProduct['variants'][number] | null {
  const required = product.optionConfig.options.filter((option) => option.required !== false && option.values.length > 1);
  if (required.some((option) => !selections[option.code])) return null;
  const matches = product.variants.filter((variant) => variant.status === 'ACTIVE' && matchesSelections(variant, selections));
  return matches.length === 1 ? matches[0]! : null;
}

export function selectionMatchCount(product: PublicProduct, selections: OptionSelections): { active: number; inactive: number } {
  const matches = product.variants.filter((variant) => matchesSelections(variant, selections));
  return {
    active: matches.filter((variant) => variant.status === 'ACTIVE').length,
    inactive: matches.filter((variant) => variant.status === 'INACTIVE').length,
  };
}

export function chooseOptionValue(product: PublicProduct, current: OptionSelections, code: string, value: string): OptionSelections {
  const next = { ...current, [code]: value };
  for (const option of product.optionConfig.options) {
    if (option.code === code || !next[option.code]) continue;
    const compatible = product.variants.some((variant) => variant.status === 'ACTIVE' && matchesSelections(variant, next, option.code));
    if (!compatible) delete next[option.code];
  }
  return next;
}
