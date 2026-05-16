import type { ExportRow } from './csv';
import { cleanExportText, writeCsvFile } from './csvFormat';
import { describeMissingShopifyFields, isShopifyReady } from '../catalogQuality';

const SHOPIFY_HEADERS = [
  'Handle',
  'Title',
  'Body (HTML)',
  'Vendor',
  'Product Category',
  'Type',
  'Tags',
  'Published',
  'Option1 Name',
  'Option1 Value',
  'Variant SKU',
  'Variant Grams',
  'Variant Inventory Tracker',
  'Variant Inventory Qty',
  'Variant Inventory Policy',
  'Variant Fulfillment Service',
  'Variant Price',
  'Variant Compare At Price',
  'Variant Requires Shipping',
  'Variant Taxable',
  'Variant Barcode',
  'Image Src',
  'Image Position',
  'Image Alt Text',
  'Gift Card',
  'SEO Title',
  'SEO Description',
  'Status',
];

function paragraphHtml(text: string): string {
  if (!text) return '';
  const escaped = cleanExportText(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return escaped
    .split(/\n\s*\n/)
    .map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
    .join('');
}

export function exportShopifyCsv(rows: ExportRow[], outPath: string): string {
  const csvRows: unknown[][] = [SHOPIFY_HEADERS];
  const blocked: string[] = [];
  for (const r of rows) {
    const e = r.entry;
    if (!isShopifyReady(e)) {
      blocked.push(`${r.asset.filename}: ${describeMissingShopifyFields(e)}`);
      continue;
    }
    if (!e) continue;
    const sku = `${e.handle || 'sku'}-${r.asset.id.slice(0, 8)}`;
    const cells: (string | number | null)[] = [
      e.handle,
      e.title,
      paragraphHtml(e.longDescription),
      e.vendor ?? '',
      e.category,
      e.productType ?? '',
      e.tags.join(', '),
      'TRUE',
      'Title',
      'Default Title',
      sku,
      '0',
      '',
      '1',
      'deny',
      'manual',
      e.suggestedPrice ?? '',
      '',
      'TRUE',
      'TRUE',
      '',
      '',
      '',
      e.shortDescription || e.title,
      'FALSE',
      e.title,
      e.shortDescription,
      'draft',
    ];
    csvRows.push(cells);
  }
  if (blocked.length > 0) {
    throw new Error(
      `Shopify export blocked. ${blocked.length} asset(s) need more catalog data:\n${blocked
        .slice(0, 12)
        .join('\n')}${blocked.length > 12 ? `\n...and ${blocked.length - 12} more` : ''}`,
    );
  }
  return writeCsvFile(outPath, csvRows);
}
