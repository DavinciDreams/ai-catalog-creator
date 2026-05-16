import React, { useState } from 'react';
import type { Project } from '../../shared/types';

interface Props {
  project: Project;
  onClose: () => void;
}

type Format = 'csv' | 'xlsx' | 'shopify';

const FORMATS: { id: Format; label: string; ext: string; description: string }[] = [
  {
    id: 'csv',
    label: 'Generic CSV',
    ext: 'csv',
    description: 'All fields, opens in Excel/Sheets/Numbers. Best for editing or custom mapping.',
  },
  {
    id: 'xlsx',
    label: 'Excel (.xlsx)',
    ext: 'xlsx',
    description: 'Formatted spreadsheet with frozen header and column widths.',
  },
  {
    id: 'shopify',
    label: 'Shopify Product CSV',
    ext: 'csv',
    description: 'Upload-ready draft products. Blocks export if title, descriptions, category, or type are missing.',
  },
];

export function ExportModal({ project, onClose }: Props): JSX.Element {
  const [format, setFormat] = useState<Format>('csv');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const handleExport = async () => {
    const folder = await window.api.dialog.pickFolder();
    if (!folder) return;
    setBusy(true);
    setResult(null);
    try {
      const fmt = FORMATS.find((f) => f.id === format)!;
      const filename = `${project.name.replace(/[^a-z0-9_-]+/gi, '_')}_${format}.${fmt.ext}`;
      const outPath = `${folder}\\${filename}`;
      let written = '';
      if (format === 'csv') written = await window.api.export.csv(project.id, outPath);
      else if (format === 'xlsx') written = await window.api.export.xlsx(project.id, outPath);
      else written = await window.api.export.shopify(project.id, outPath);
      setResult(written);
    } catch (e) {
      alert(`Export failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Export Catalog</h2>
        <p style={{ color: 'var(--text-dim)', fontSize: 13, marginTop: 0 }}>
          Export your catalog rows for "{project.name}". Shopify export only allows complete
          product rows; incomplete rows stay queued for enrichment.
        </p>
        {FORMATS.map((f) => (
          <label
            key={f.id}
            style={{
              display: 'flex',
              gap: 10,
              padding: 10,
              border: `1px solid ${format === f.id ? 'var(--accent)' : 'var(--border)'}`,
              borderRadius: 6,
              marginBottom: 8,
              cursor: 'pointer',
            }}
          >
            <input
              type="radio"
              checked={format === f.id}
              onChange={() => setFormat(f.id)}
              style={{ marginTop: 3 }}
            />
            <div>
              <div style={{ fontWeight: 600 }}>{f.label}</div>
              <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>{f.description}</div>
            </div>
          </label>
        ))}
        {result && (
          <div
            style={{
              padding: 10,
              background: '#16321f',
              color: 'var(--ok)',
              borderRadius: 6,
              fontSize: 12,
              marginTop: 12,
              wordBreak: 'break-all',
            }}
          >
            Exported to: {result}
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'flex-end' }}>
          <button onClick={onClose}>Close</button>
          <button className="primary" onClick={handleExport} disabled={busy}>
            {busy ? 'Exporting...' : 'Choose folder & export'}
          </button>
        </div>
      </div>
    </div>
  );
}
