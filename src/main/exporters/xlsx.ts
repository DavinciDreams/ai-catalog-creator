import ExcelJS from 'exceljs';
import type { ExportRow } from './csv';

export async function exportXlsx(rows: ExportRow[], outPath: string): Promise<string> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'AI Catalog Creator';
  wb.created = new Date();

  const sheet = wb.addWorksheet('Catalog');
  sheet.columns = [
    { header: 'Filename', key: 'filename', width: 30 },
    { header: 'Kind', key: 'kind', width: 10 },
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
    { header: 'LLM Provider', key: 'provider', width: 14 },
    { header: 'LLM Model', key: 'model', width: 30 },
    { header: 'Absolute Path', key: 'abs', width: 60 },
    { header: 'Thumbnail Path', key: 'thumb', width: 60 },
  ];

  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];

  for (const r of rows) {
    const e = r.entry;
    sheet.addRow({
      filename: r.asset.filename,
      kind: r.asset.kind,
      title: e?.title ?? '',
      handle: e?.handle ?? '',
      short: e?.shortDescription ?? '',
      long: e?.longDescription ?? '',
      category: e?.category ?? '',
      subcategory: e?.subcategory ?? '',
      product_type: e?.productType ?? '',
      tags: (e?.tags ?? []).join(', '),
      price: e?.suggestedPrice ?? '',
      vendor: e?.vendor ?? '',
      provider: e?.llmProvider ?? '',
      model: e?.llmModel ?? '',
      abs: r.asset.absolutePath,
      thumb: r.asset.thumbnailPath ?? '',
    });
  }

  await wb.xlsx.writeFile(outPath);
  return outPath;
}
