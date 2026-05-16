import fs from 'node:fs';

function normalizeCellText(value: string): string {
  return value
    .normalize('NFC')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = normalizeCellText(String(value));
  if (/[",\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function writeCsvFile(outPath: string, rows: unknown[][]): string {
  const csv = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  fs.writeFileSync(outPath, `\uFEFF${csv}\r\n`, 'utf8');
  return outPath;
}
