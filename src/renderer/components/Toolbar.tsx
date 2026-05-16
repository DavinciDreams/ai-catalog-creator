import React, { useEffect, useState } from 'react';
import type {
  Asset,
  EnrichmentProgress,
  Project,
  ProviderId,
  ScanProgress,
} from '../../shared/types';

interface Props {
  project: Project;
  assets: Asset[];
  scanProgress: ScanProgress | null;
  enrichProgress: EnrichmentProgress | null;
  onEnrichAll: () => void;
  onSetProvider: (providerId: string, model: string) => void;
  onExport: () => void;
  refreshToken: number;
}

const PROVIDER_LABELS: Record<ProviderId, string> = {
  ollama: 'Ollama (local)',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  openrouter: 'OpenRouter',
  nvidia: 'NVIDIA NIM',
};

export function Toolbar({
  project,
  assets,
  scanProgress,
  enrichProgress,
  onEnrichAll,
  onSetProvider,
  onExport,
  refreshToken,
}: Props): JSX.Element {
  const [models, setModels] = useState<string[]>([]);
  const [providers, setProviders] = useState<{ id: ProviderId; enabled: boolean }[]>([]);

  useEffect(() => {
    void window.api.providers.list().then((list) =>
      setProviders(list.map((p) => ({ id: p.id, enabled: p.enabled }))),
    );
  }, [refreshToken]);

  useEffect(() => {
    void window.api.providers.listModels(project.activeProvider).then((list) => {
      setModels(list.includes(project.activeModel) ? list : [project.activeModel, ...list]);
    });
  }, [project.activeProvider, project.activeModel]);

  const readyCount = assets.filter((a) => a.status === 'ready').length;
  const errorCount = assets.filter((a) => a.status === 'error').length;
  const enrichingCount = assets.filter(
    (a) => a.status === 'enriching' || a.status === 'preparing',
  ).length;

  return (
    <div className="toolbar">
      <select
        value={project.activeProvider}
        onChange={(e) => {
          const newProvider = e.target.value as ProviderId;
          void window.api.providers.listModels(newProvider).then((list) => {
            const m = list[0] ?? project.activeModel;
            onSetProvider(newProvider, m);
          });
        }}
      >
        {providers.map((p) => (
          <option key={p.id} value={p.id} disabled={!p.enabled}>
            {PROVIDER_LABELS[p.id]}
            {!p.enabled ? ' (no key)' : ''}
          </option>
        ))}
      </select>
      <select
        value={project.activeModel}
        onChange={(e) => onSetProvider(project.activeProvider, e.target.value)}
      >
        {models.length === 0 && <option>{project.activeModel}</option>}
        {models.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
      <button className="primary" onClick={onEnrichAll} disabled={enrichingCount > 0}>
        {enrichingCount > 0 ? `Enriching... ${enrichingCount}` : `Auto-Catalog ${assets.length} assets`}
      </button>
      <button onClick={onExport} disabled={readyCount === 0}>
        Export
      </button>
      <div className="spacer" />
      <div className="status">
        {scanProgress && scanProgress.currentFile && (
          <span>Scanning: {scanProgress.scanned}/{scanProgress.total}</span>
        )}
        {enrichProgress && enrichProgress.total > 0 && (
          <span>
            {' '}Enrich: {enrichProgress.completed}/{enrichProgress.total}
          </span>
        )}
        <span style={{ marginLeft: 8 }}>
          {assets.length} assets · {readyCount} ready
          {errorCount > 0 ? ` · ${errorCount} errors` : ''}
        </span>
      </div>
    </div>
  );
}
