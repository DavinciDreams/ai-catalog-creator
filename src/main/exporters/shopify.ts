import type { ExportRow, ExportVariant } from './csv';
import { cleanExportText, writeCsvFile } from './csvFormat';
import { describeMissingShopifyFields, isShopifyReady } from '../catalogQuality';
import type { Asset } from '../../shared/types';

// Shopify product CSV — one row per variant, sharing the Handle column.
// Additional image rows are emitted with only Handle + Image fields populated.

// Shopify product CSV columns. The trailing `Turntable Video (product.metafields.custom.turntable_video)`
// is a metafield column — Shopify accepts arbitrary metafield columns in CSV import as long as
// a matching metafield definition exists on the shop. If the merchant hasn't defined one, the
// column is ignored on import (it doesn't break the upload), and they can define it later.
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
  'Variant Image',
  'Gift Card',
  'SEO Title',
  'SEO Description',
  'Status',
  'Turntable Video (product.metafields.custom.turntable_video)',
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

function variantImageForExport(ev: ExportVariant): Asset | null {
  // Prefer user-shot preview, then additional view, then primary image, then first turntable render.
  const order: Array<Asset['role']> = [
    'preview_image',
    'primary_image',
    'additional_view',
    'turntable_render',
  ];
  for (const role of order) {
    const a = ev.assets.find((x) => x.role === role);
    if (a) return a;
  }
  return null;
}

function allProductImages(rows: ExportVariant[]): Asset[] {
  // Deduplicate across variants, preserve order: preview/primary first, then renders.
  const seen = new Set<string>();
  const ordered: Asset[] = [];
  const roleOrder: Array<Asset['role']> = [
    'preview_image',
    'primary_image',
    'additional_view',
    'turntable_render',
  ];
  for (const role of roleOrder) {
    for (const ev of rows) {
      for (const a of ev.assets) {
        if (a.role !== role) continue;
        if (seen.has(a.absolutePath)) continue;
        seen.add(a.absolutePath);
        ordered.push(a);
      }
    }
  }
  return ordered;
}

export function exportShopifyCsv(rows: ExportRow[], outPath: string): string {
  const csvRows: unknown[][] = [SHOPIFY_HEADERS];
  const blocked: string[] = [];

  for (const r of rows) {
    const e = r.entry;
    if (!isShopifyReady(e)) {
      blocked.push(`${r.product.name}: ${describeMissingShopifyFields(e)}`);
      continue;
    }
    if (!e) continue;

    const variantsWithOptions = r.product.optionNames.length > 0;
    const option1Name = variantsWithOptions ? r.product.optionNames[0] : 'Title';

    // Emit one row per variant. The first variant carries the full product columns;
    // subsequent variants carry only Handle + variant columns + image position.
    const allImages = allProductImages(r.variants);
    let imagePosition = 0;

    // Pick a turntable video for the product — use the first one found across variants.
    let productVideoPath = '';
    for (const v of r.variants) {
      const vid = v.assets.find((a) => a.role === 'turntable_video');
      if (vid) {
        productVideoPath = vid.absolutePath;
        break;
      }
    }

    for (let i = 0; i < r.variants.length; i++) {
      const v = r.variants[i];
      const sku = v.variant.sku ?? `${e.handle || 'sku'}-${v.variant.id.slice(0, 8)}`;
      const optionValue = variantsWithOptions
        ? v.variant.optionValues[0] ?? `Variant ${i + 1}`
        : 'Default Title';
      const variantImage = variantImageForExport(v);
      const variantShort = v.variantEntry?.shortDescription || e.shortDescription;
      const variantLong = v.variantEntry?.longDescription || e.longDescription;

      // For each variant, advance the image position counter as we attribute one product image to it.
      const myImage = allImages[imagePosition] ?? null;
      const imageSrc = myImage ? myImage.absolutePath : '';
      const imageAlt = myImage
        ? (variantShort || e.title)
        : '';
      imagePosition += myImage ? 1 : 0;

      const cells: (string | number | null)[] = [
        e.handle,
        i === 0 ? e.title : '',
        i === 0 ? paragraphHtml(variantLong) : '',
        i === 0 ? e.vendor ?? '' : '',
        i === 0 ? e.category : '',
        i === 0 ? e.productType ?? '' : '',
        i === 0 ? e.tags.join(', ') : '',
        i === 0 ? 'TRUE' : '',
        i === 0 ? option1Name : '',
        optionValue,
        sku,
        '0',
        '',
        '1',
        'deny',
        'manual',
        v.variant.price ?? e.suggestedPrice ?? '',
        '',
        'TRUE',
        'TRUE',
        '',
        imageSrc,
        myImage ? imagePosition : '',
        imageAlt,
        variantImage ? variantImage.absolutePath : '',
        'FALSE',
        i === 0 ? e.title : '',
        i === 0 ? e.shortDescription : '',
        i === 0 ? 'draft' : '',
        i === 0 ? productVideoPath : '',
      ];
      csvRows.push(cells);
    }

    // Emit additional product image rows for any remaining unattributed images.
    while (imagePosition < allImages.length) {
      const img = allImages[imagePosition];
      imagePosition += 1;
      const cells: (string | number | null)[] = [
        e.handle,
        '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '',
        img.absolutePath,
        imagePosition,
        e.shortDescription || e.title,
        '',
        '', '', '', '',
        '',
      ];
      csvRows.push(cells);
    }
  }

  if (blocked.length > 0) {
    throw new Error(
      `Shopify export blocked. ${blocked.length} product(s) need more catalog data:\n${blocked
        .slice(0, 12)
        .join('\n')}${blocked.length > 12 ? `\n...and ${blocked.length - 12} more` : ''}`,
    );
  }
  return writeCsvFile(outPath, csvRows);
}
