import fs from 'node:fs';
import path from 'node:path';
import type { ExportRow } from './csv';

function escapeCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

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
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return escaped
    .split(/\n\s*\n/)
    .map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
    .join('');
}

export function exportShopifyCsv(rows: ExportRow[], outPath: string): string {
  const lines = [SHOPIFY_HEADERS.join(',')];
  for (const r of rows) {
    const e = r.entry;
    if (!e) continue;
    const sku = `${e.handle || 'sku'}-${r.asset.id.slice(0, 8)}`;
    const imageSrc = r.asset.thumbnailPath ? path.basename(r.asset.thumbnailPath) : '';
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
      imageSrc,
      '1',
      e.shortDescription || e.title,
      'FALSE',
      e.title,
      e.shortDescription,
      'draft',
    ];
    lines.push(cells.map(escapeCell).join(','));
  }
  fs.writeFileSync(outPath, lines.join('\n'), 'utf8');
  return outPath;
}
