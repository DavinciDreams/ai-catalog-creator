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
  nemotron: 'Nemotron',
  nvidia: 'NVIDIA NIM',
};

function percent(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}

function ProgressBar({ value }: { value: number }): JSX.Element {
  return (
    <div className="progress-bar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
      <div style={{ width: `${value}%` }} />
    </div>
  );
}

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
  const discoveredCount = assets.filter((a) => a.status === 'discovered').length;
  const enrichingCount = assets.filter(
    (a) => a.status === 'enriching' || a.status === 'preparing',
  ).length;
  const queuedCount = assets.filter((a) => a.status !== 'ready').length;
  const catalogedCount = readyCount + errorCount;
  const scanPercent = scanProgress ? percent(scanProgress.scanned, scanProgress.total) : 100;
  const catalogPercent = percent(catalogedCount, assets.length);
  const enrichPercent = enrichProgress ? percent(enrichProgress.completed, enrichProgress.total) : 0;
  const isScanning = Boolean(scanProgress?.currentFile);
  const isEnriching = Boolean(
    enrichProgress && enrichProgress.total > 0 && enrichProgress.completed < enrichProgress.total,
  );
  const resumeSummary =
    readyCount > 0
      ? `${readyCount} completed asset${readyCount === 1 ? '' : 's'} will be skipped; ${queuedCount} queued for processing.`
      : `${queuedCount} asset${queuedCount === 1 ? '' : 's'} queued for processing.`;

  return (
    <div className="toolbar-wrap">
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
        <button
          className="primary"
          onClick={onEnrichAll}
          disabled={enrichingCount > 0 || assets.length === 0}
        >
          {enrichingCount > 0 ? `Enriching... ${enrichingCount}` : `Auto-Catalog ${queuedCount} queued`}
        </button>
        <button onClick={onExport} disabled={readyCount === 0}>
          Export
        </button>
        <div className="spacer" />
        <div className="status">
          {assets.length} assets - {readyCount} ready
          {errorCount > 0 ? ` - ${errorCount} errors` : ''}
        </div>
      </div>

      <div className="progress-panel">
        <div className="resume-note">
          <span>Resume mode</span>
          <strong>{resumeSummary}</strong>
        </div>
        <div className="progress-item">
          <div className="progress-heading">
            <span>{isScanning ? 'Scanning Assets' : 'Scan Complete'}</span>
            <strong>
              {scanProgress
                ? `${scanProgress.scanned}/${scanProgress.total}`
                : `${assets.length}/${assets.length}`}
            </strong>
          </div>
          <ProgressBar value={scanPercent} />
          <div className="progress-detail">
            {isScanning ? scanProgress?.currentFile : `${assets.length} supported assets found`}
          </div>
        </div>

        <div className="progress-item">
          <div className="progress-heading">
            <span>{isEnriching ? 'Cataloging Assets' : 'Catalog Progress'}</span>
            <strong>
              {isEnriching && enrichProgress
                ? `${enrichProgress.completed}/${enrichProgress.total}`
                : `${catalogedCount}/${assets.length}`}
            </strong>
          </div>
          <ProgressBar value={isEnriching ? enrichPercent : catalogPercent} />
          <div className="progress-detail">
            {discoveredCount} pending - {readyCount} skipped as complete
            {errorCount > 0 ? ` - ${errorCount} errors` : ''}
          </div>
        </div>
      </div>
    </div>
  );
}
