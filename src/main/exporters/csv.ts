import fs from 'node:fs';
import type { Asset, CatalogEntry } from '../../shared/types';

function escapeCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export interface ExportRow {
  asset: Asset;
  entry: CatalogEntry | null;
}

export function exportGenericCsv(rows: ExportRow[], outPath: string): string {
  const headers = [
    'filename',
    'relative_path',
    'absolute_path',
    'kind',
    'title',
    'handle',
    'short_description',
    'long_description',
    'category',
    'subcategory',
    'product_type',
    'tags',
    'attributes_json',
    'suggested_price_usd',
    'vendor',
    'llm_provider',
    'llm_model',
    'thumbnail_path',
  ];
  const lines = [headers.join(',')];
  for (const r of rows) {
    const e = r.entry;
    lines.push(
      [
        r.asset.filename,
        r.asset.relativePath,
        r.asset.absolutePath,
        r.asset.kind,
        e?.title ?? '',
        e?.handle ?? '',
        e?.shortDescription ?? '',
        e?.longDescription ?? '',
        e?.category ?? '',
        e?.subcategory ?? '',
        e?.productType ?? '',
        (e?.tags ?? []).join('|'),
        e ? JSON.stringify(e.attributes) : '',
        e?.suggestedPrice ?? '',
        e?.vendor ?? '',
        e?.llmProvider ?? '',
        e?.llmModel ?? '',
        r.asset.thumbnailPath ?? '',
      ]
        .map(escapeCell)
        .join(','),
    );
  }
  fs.writeFileSync(outPath, lines.join('\n'), 'utf8');
  return outPath;
}
