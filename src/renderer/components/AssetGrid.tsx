import React, { useEffect, useState } from 'react';
import type { Asset } from '../../shared/types';

interface Props {
  assets: Asset[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

function AssetCard({
  asset,
  selected,
  onClick,
}: {
  asset: Asset;
  selected: boolean;
  onClick: () => void;
}): JSX.Element {
  const [thumb, setThumb] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (asset.thumbnailPath) {
      void window.api.assets.getThumbnailDataUrl(asset.id).then((url) => {
        if (!cancelled) setThumb(url);
      });
    } else {
      setThumb(null);
    }
    return () => {
      cancelled = true;
    };
  }, [asset.id, asset.thumbnailPath]);

  return (
    <div className={`card ${selected ? 'selected' : ''}`} onClick={onClick}>
      <div className="thumb">
        {thumb ? (
          <img src={thumb} alt={asset.filename} />
        ) : (
          <div className="placeholder">
            {asset.kind === 'model3d' ? '3D Model' : asset.kind === 'image' ? 'Image' : asset.kind}
            <br />
            <small>{asset.extension}</small>
          </div>
        )}
      </div>
      <div className="card-body">
        <div className="card-title" title={asset.filename}>
          {asset.filename}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className={`status-badge status-${asset.status}`}>{asset.status}</span>
          <span className="card-meta">{asset.kind}</span>
        </div>
      </div>
    </div>
  );
}

export function AssetGrid({ assets, selectedId, onSelect }: Props): JSX.Element {
  if (assets.length === 0) {
    return (
      <div style={{ color: 'var(--text-dim)', padding: 40, textAlign: 'center' }}>
        Scanning for assets...
      </div>
    );
  }
  return (
    <div className="grid">
      {assets.map((a) => (
        <AssetCard
          key={a.id}
          asset={a}
          selected={a.id === selectedId}
          onClick={() => onSelect(a.id)}
        />
      ))}
    </div>
  );
}
