import ExcelJS from 'exceljs';
import type { ExportRow } from './csv';

export async function exportXlsx(rows: ExportRow[], outPath: string): Promise<string> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'AI Catalog Creator';
  wb.created = new Date();

  const sheet = wb.addWorksheet('Catalog');
  sheet.columns = [
    { header: 'Product', key: 'product', width: 30 },
    { header: 'Variant', key: 'variant', width: 22 },
    { header: 'Kind', key: 'kind', width: 12 },
    { header: 'Title', key: 'title', width: 30 },
    { header: 'Handle', key: 'handle', width: 30 },
    { header: 'Short Description', key: 'short', width: 50 },
    { header: 'Long Description', key: 'long', width: 80 },
    { header: 'Category', key: 'category', width: 20 },
    { header: 'Subcategory', key: 'subcategory', width: 20 },
    { header: 'Product Type', key: 'product_type', width: 20 },
    { header: 'Tags', key: 'tags', width: 40 },
    { header: 'Price (USD)', key: 'price', width: 12 },
    { header: 'Vendor', key: 'vendor', width: 20 },
    { header: 'Primary File', key: 'primary', width: 30 },
    { header: 'Primary Path', key: 'abs', width: 60 },
    { header: 'LLM Provider', key: 'provider', width: 14 },
    { header: 'LLM Model', key: 'model', width: 30 },
  ];

  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];

  for (const r of rows) {
    const e = r.entry;
    for (const v of r.variants) {
      const primary = v.assets.find((a) => a.id === v.variant.primaryAssetId) ?? v.assets[0];
      sheet.addRow({
        product: r.product.name,
        variant: v.variant.optionValues.join(' / ') || 'Default',
        kind: r.product.kind,
        title: e?.title ?? '',
        handle: e?.handle ?? '',
        short: v.variantEntry?.shortDescription || e?.shortDescription || '',
        long: v.variantEntry?.longDescription || e?.longDescription || '',
        category: e?.category ?? '',
        subcategory: e?.subcategory ?? '',
        product_type: e?.productType ?? '',
        tags: (v.variantEntry?.tags?.length ? v.variantEntry.tags : e?.tags ?? []).join(', '),
        price: v.variant.price ?? e?.suggestedPrice ?? '',
        vendor: e?.vendor ?? '',
        primary: primary?.filename ?? '',
        abs: primary?.absolutePath ?? '',
        provider: e?.llmProvider ?? '',
        model: e?.llmModel ?? '',
      });
    }
  }

  await wb.xlsx.writeFile(outPath);
  return outPath;
}
