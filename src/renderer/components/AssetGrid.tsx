import React, { useEffect, useState } from 'react';
import type { Product } from '../../shared/types';

interface Props {
  products: Product[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

function ProductCard({
  product,
  selected,
  onClick,
}: {
  product: Product;
  selected: boolean;
  onClick: () => void;
}): JSX.Element {
  const [thumb, setThumb] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void window.api.products.getThumbnailDataUrl(product.id).then((url) => {
      if (!cancelled) setThumb(url);
    });
    return () => {
      cancelled = true;
    };
  }, [product.id, product.updatedAt, product.status]);

  return (
    <div className={`card ${selected ? 'selected' : ''}`} onClick={onClick}>
      <div className="thumb">
        {thumb ? (
          <img src={thumb} alt={product.name} />
        ) : (
          <div className="placeholder">
            {product.kind === 'model3d'
              ? '3D Model'
              : product.kind === 'pbr_material'
                ? 'PBR Material'
                : product.kind === 'image'
                  ? 'Image'
                  : 'Mixed'}
          </div>
        )}
      </div>
      <div className="card-body">
        <div className="card-title" title={product.name}>
          {product.name}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className={`status-badge status-${product.status}`}>{product.status}</span>
          <span className="card-meta">{product.kind}</span>
        </div>
        {product.variantSuggestionKey && (
          <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 4 }}>
            Possible variant of others
          </div>
        )}
      </div>
    </div>
  );
}

export function ProductGrid({ products, selectedId, onSelect }: Props): JSX.Element {
  if (products.length === 0) {
    return (
      <div style={{ color: 'var(--text-dim)', padding: 40, textAlign: 'center' }}>
        Scanning for products...
      </div>
    );
  }
  return (
    <div className="grid">
      {products.map((p) => (
        <ProductCard
          key={p.id}
          product={p}
          selected={p.id === selectedId}
          onClick={() => onSelect(p.id)}
        />
      ))}
    </div>
  );
}

// Back-compat export name (matches the old import path used by App.tsx during the transition).
export const AssetGrid = ProductGrid;
