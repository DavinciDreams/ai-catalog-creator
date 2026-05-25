import type {
  Asset,
  CatalogEntry,
  Product,
  Variant,
  VariantCatalogEntry,
} from '../../shared/types';
import { writeCsvFile } from './csvFormat';

export interface ExportVariant {
  variant: Variant;
  variantEntry: VariantCatalogEntry | null;
  assets: Asset[];
}

export interface ExportRow {
  product: Product;
  entry: CatalogEntry | null;
  variants: ExportVariant[];
}

export function exportGenericCsv(rows: ExportRow[], outPath: string): string {
  const headers = [
    'product_id',
    'product_name',
    'product_handle',
    'product_root_path',
    'product_kind',
    'variant_position',
    'variant_option_values',
    'variant_filename',
    'variant_path',
    'title',
    'short_description',
    'long_description',
    'category',
    'subcategory',
    'product_type',
    'tags',
    'attributes_json',
    'suggested_price_usd',
    'vendor',
    'image_paths',
    'turntable_video_path',
    'llm_provider',
    'llm_model',
  ];
  const csvRows: unknown[][] = [headers];
  for (const r of rows) {
    const e = r.entry;
    for (const v of r.variants) {
      const primary = v.assets.find((a) => a.id === v.variant.primaryAssetId) ?? v.assets[0];
      const imagePaths = v.assets
        .filter(
          (a) =>
            a.role === 'preview_image' ||
            a.role === 'additional_view' ||
            a.role === 'primary_image' ||
            a.role === 'turntable_render',
        )
        .map((a) => a.absolutePath)
        .join('|');
      const videoPath = v.assets.find((a) => a.role === 'turntable_video')?.absolutePath ?? '';
      const short = v.variantEntry?.shortDescription || e?.shortDescription || '';
      const long = v.variantEntry?.longDescription || e?.longDescription || '';
      const tags = (v.variantEntry?.tags?.length ? v.variantEntry.tags : e?.tags ?? []).join('|');
      csvRows.push([
        r.product.id,
        r.product.name,
        r.product.handle,
        r.product.rootPath,
        r.product.kind,
        v.variant.position,
        v.variant.optionValues.join(' / '),
        primary?.filename ?? '',
        primary?.absolutePath ?? '',
        e?.title ?? r.product.name,
        short,
        long,
        e?.category ?? '',
        e?.subcategory ?? '',
        e?.productType ?? '',
        tags,
        e ? JSON.stringify(e.attributes) : '',
        v.variant.price ?? e?.suggestedPrice ?? '',
        e?.vendor ?? '',
        imagePaths,
        videoPath,
        e?.llmProvider ?? '',
        e?.llmModel ?? '',
      ]);
    }
  }
  return writeCsvFile(outPath, csvRows);
}
