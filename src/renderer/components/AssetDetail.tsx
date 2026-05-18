import React, { useEffect, useState } from 'react';
import type {
  Asset,
  CatalogEntry,
  Product,
  Variant,
  VariantCatalogEntry,
} from '../../shared/types';

interface Props {
  product: Product;
  entry: CatalogEntry | null;
  onEnrich: () => void;
  onSave: (entry: CatalogEntry) => void;
  onDelete: () => void;
  onMerged?: () => void;
}

function emptyEntry(product: Product): CatalogEntry {
  return {
    productId: product.id,
    title: product.name,
    handle: product.handle,
    shortDescription: '',
    longDescription: '',
    category: '',
    subcategory: null,
    tags: [],
    attributes: {},
    suggestedPrice: null,
    vendor: null,
    productType: null,
    llmProvider: '',
    llmModel: '',
    llmCostUsd: null,
    llmDurationMs: null,
    generatedAt: 0,
    editedByUser: false,
  };
}

export function ProductDetail({
  product,
  entry,
  onEnrich,
  onSave,
  onDelete,
  onMerged,
}: Props): JSX.Element {
  const [draft, setDraft] = useState<CatalogEntry>(entry ?? emptyEntry(product));
  const [variants, setVariants] = useState<Variant[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [variantEntries, setVariantEntries] = useState<VariantCatalogEntry[]>([]);
  const [siblings, setSiblings] = useState<Product[]>([]);
  const [selectedSiblings, setSelectedSiblings] = useState<Set<string>>(new Set());
  const [optionName, setOptionName] = useState<string>('Variant');
  const [merging, setMerging] = useState(false);

  useEffect(() => {
    setDraft(entry ?? emptyEntry(product));
  }, [product.id, entry]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      window.api.products.listVariants(product.id),
      window.api.products.listAssets(product.id),
      window.api.catalog.listVariantEntries(product.id),
      window.api.products.listSuggestedSiblings(product.id),
    ]).then(([vs, as, ves, sibs]) => {
      if (cancelled) return;
      setVariants(vs);
      setAssets(as);
      setVariantEntries(ves);
      setSiblings(sibs);
      setSelectedSiblings(new Set(sibs.map((s) => s.id)));
    });
    return () => {
      cancelled = true;
    };
  }, [product.id, product.updatedAt]);

  const doMerge = async () => {
    if (selectedSiblings.size === 0) return;
    setMerging(true);
    try {
      await window.api.products.mergeAsVariants(
        product.id,
        Array.from(selectedSiblings),
        optionName.trim() || 'Variant',
      );
      onMerged?.();
    } catch (e) {
      alert(`Merge failed: ${(e as Error).message}`);
    } finally {
      setMerging(false);
    }
  };

  const update = <K extends keyof CatalogEntry>(key: K, value: CatalogEntry[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const variantEntryByVariantId = new Map(variantEntries.map((ve) => [ve.variantId, ve]));

  return (
    <div className="detail">
      <h3>{product.name}</h3>
      <div className="meta">
        {product.kind} · {variants.length} variant{variants.length === 1 ? '' : 's'} ·{' '}
        {assets.length} file{assets.length === 1 ? '' : 's'} ·{' '}
        <span className={`status-badge status-${product.status}`}>{product.status}</span>
      </div>

      {product.errorMessage && (
        <div
          style={{
            background: '#341b22',
            color: 'var(--danger)',
            padding: 8,
            borderRadius: 6,
            marginBottom: 12,
            fontSize: 12,
          }}
        >
          {product.errorMessage}
        </div>
      )}

      {siblings.length > 0 && (
        <div
          style={{
            background: '#1a2540',
            border: '1px solid #2a3354',
            borderRadius: 6,
            padding: 12,
            marginBottom: 12,
            fontSize: 13,
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: 8 }}>
            Looks like variants of the same product
          </div>
          <div style={{ color: 'var(--text-dim)', fontSize: 12, marginBottom: 8 }}>
            Other products in this folder share a name pattern with "{product.name}". Merge them as
            variants of one Shopify product?
          </div>
          <div style={{ marginBottom: 8 }}>
            {siblings.map((s) => (
              <label
                key={s.id}
                style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 0' }}
              >
                <input
                  type="checkbox"
                  checked={selectedSiblings.has(s.id)}
                  onChange={(e) => {
                    const next = new Set(selectedSiblings);
                    if (e.target.checked) next.add(s.id);
                    else next.delete(s.id);
                    setSelectedSiblings(next);
                  }}
                />
                <span>{s.name}</span>
              </label>
            ))}
          </div>
          <div className="form-row" style={{ marginBottom: 8 }}>
            <label>Option name</label>
            <input
              value={optionName}
              onChange={(e) => setOptionName(e.target.value)}
              placeholder="e.g. Material, Color, Size"
            />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="primary"
              onClick={() => void doMerge()}
              disabled={merging || selectedSiblings.size === 0}
            >
              {merging
                ? 'Merging…'
                : `Merge ${selectedSiblings.size} into "${product.name}"`}
            </button>
            <button
              onClick={() => {
                setSiblings([]);
                setSelectedSiblings(new Set());
              }}
              disabled={merging}
            >
              Keep separate
            </button>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <button className="primary" onClick={onEnrich}>
          {entry ? 'Re-enrich' : 'Enrich with AI'}
        </button>
        <button onClick={() => onSave(draft)} disabled={!entry}>
          Save edits
        </button>
        <button className="danger" onClick={onDelete}>
          Delete from catalog
        </button>
      </div>

      <div className="form-row">
        <label>Title</label>
        <input value={draft.title} onChange={(e) => update('title', e.target.value)} />
      </div>
      <div className="form-row">
        <label>Handle (URL slug)</label>
        <input value={draft.handle} onChange={(e) => update('handle', e.target.value)} />
      </div>
      <div className="form-row">
        <label>Short description</label>
        <textarea
          value={draft.shortDescription}
          onChange={(e) => update('shortDescription', e.target.value)}
        />
      </div>
      <div className="form-row">
        <label>Long description</label>
        <textarea
          rows={5}
          value={draft.longDescription}
          onChange={(e) => update('longDescription', e.target.value)}
        />
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <div className="form-row" style={{ flex: 1 }}>
          <label>Category</label>
          <input value={draft.category} onChange={(e) => update('category', e.target.value)} />
        </div>
        <div className="form-row" style={{ flex: 1 }}>
          <label>Subcategory</label>
          <input
            value={draft.subcategory ?? ''}
            onChange={(e) => update('subcategory', e.target.value || null)}
          />
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <div className="form-row" style={{ flex: 1 }}>
          <label>Product type</label>
          <input
            value={draft.productType ?? ''}
            onChange={(e) => update('productType', e.target.value || null)}
          />
        </div>
        <div className="form-row" style={{ flex: 1 }}>
          <label>Vendor</label>
          <input
            value={draft.vendor ?? ''}
            onChange={(e) => update('vendor', e.target.value || null)}
          />
        </div>
        <div className="form-row" style={{ width: 100 }}>
          <label>Price USD</label>
          <input
            type="number"
            step="0.01"
            value={draft.suggestedPrice ?? ''}
            onChange={(e) =>
              update('suggestedPrice', e.target.value ? Number(e.target.value) : null)
            }
          />
        </div>
      </div>
      <div className="form-row">
        <label>Tags (comma-separated)</label>
        <input
          value={draft.tags.join(', ')}
          onChange={(e) =>
            update(
              'tags',
              e.target.value
                .split(',')
                .map((t) => t.trim())
                .filter(Boolean),
            )
          }
        />
      </div>

      <details style={{ marginTop: 16 }}>
        <summary style={{ cursor: 'pointer', color: 'var(--text-dim)', fontSize: 13 }}>
          Files in this product ({assets.length})
        </summary>
        <ul style={{ paddingLeft: 16, marginTop: 8, fontSize: 12, color: 'var(--text-dim)' }}>
          {assets.map((a) => (
            <li key={a.id}>
              <code>{a.role}</code> — {a.filename}
            </li>
          ))}
        </ul>
      </details>

      {variants.length > 1 && (
        <details style={{ marginTop: 8 }} open>
          <summary style={{ cursor: 'pointer', color: 'var(--text-dim)', fontSize: 13 }}>
            Variants ({variants.length})
          </summary>
          <ul style={{ paddingLeft: 16, marginTop: 8, fontSize: 12, color: 'var(--text-dim)' }}>
            {variants.map((v) => {
              const ve = variantEntryByVariantId.get(v.id);
              return (
                <li key={v.id} style={{ marginBottom: 6 }}>
                  <strong>{v.optionValues.join(' / ') || 'Default'}</strong>
                  {ve?.shortDescription ? ` — ${ve.shortDescription}` : ''}
                </li>
              );
            })}
          </ul>
        </details>
      )}

      {entry && (
        <div className="meta" style={{ marginTop: 12 }}>
          Generated by {entry.llmProvider}/{entry.llmModel}
          {entry.llmDurationMs ? ` in ${(entry.llmDurationMs / 1000).toFixed(1)}s` : ''}
          {entry.editedByUser ? ' · edited' : ''}
        </div>
      )}
    </div>
  );
}

// Back-compat alias for the previous component name during transition.
export const AssetDetail = ProductDetail;
