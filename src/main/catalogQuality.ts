import type { CatalogEntry } from '../shared/types';

export const SHOPIFY_REQUIRED_FIELDS = [
  'title',
  'handle',
  'long description',
  'short description',
  'category',
  'product type',
] as const;

function hasText(value: string | null | undefined): boolean {
  return Boolean(value?.trim());
}

export function getMissingShopifyFields(entry: CatalogEntry | null): string[] {
  if (!entry) return [...SHOPIFY_REQUIRED_FIELDS];
  const missing: string[] = [];
  if (!hasText(entry.title)) missing.push('title');
  if (!hasText(entry.handle)) missing.push('handle');
  if (!hasText(entry.longDescription)) missing.push('long description');
  if (!hasText(entry.shortDescription)) missing.push('short description');
  if (!hasText(entry.category) || entry.category === 'Uncategorized') missing.push('category');
  if (!hasText(entry.productType)) missing.push('product type');
  return missing;
}

export function describeMissingShopifyFields(entry: CatalogEntry | null): string {
  const missing = getMissingShopifyFields(entry);
  return missing.length > 0 ? `Missing Shopify fields: ${missing.join(', ')}` : '';
}

export function isShopifyReady(entry: CatalogEntry | null): boolean {
  return getMissingShopifyFields(entry).length === 0;
}
