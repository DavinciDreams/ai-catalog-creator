import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Analytics } from '@vercel/analytics/react';
import type {
  Asset,
  CatalogEntry,
  EnrichmentProgress,
  Project,
  ScanProgress,
} from '../shared/types';
import { ProjectSidebar } from './components/ProjectSidebar';
import { AssetGrid } from './components/AssetGrid';
import { AssetDetail } from './components/AssetDetail';
import { ProvidersModal } from './components/ProvidersModal';
import { ExportModal } from './components/ExportModal';
import { Toolbar } from './components/Toolbar';
import { StartupSetupModal } from './components/StartupSetupModal';

type AssetFilter = 'all' | 'processed' | 'not-processed';

export function App(): JSX.Element {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<CatalogEntry | null>(null);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [enrichProgress, setEnrichProgress] = useState<EnrichmentProgress | null>(null);
  const [showProviders, setShowProviders] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [providerRefreshToken, setProviderRefreshToken] = useState(0);
  const [catalogCreateStatus, setCatalogCreateStatus] = useState<string | null>(null);
  const [assetFilter, setAssetFilter] = useState<AssetFilter>('all');
  const [showStartupSetup, setShowStartupSetup] = useState(
    () => window.localStorage.getItem('aiCatalogCreator.startupSetupComplete') !== 'true',
  );
  const [pendingCatalog, setPendingCatalog] = useState<{
    folder: string;
    defaultName: string;
    name: string;
  } | null>(null);

  const refreshProjects = useCallback(async () => {
    const list = await window.api.project.list();
    setProjects(list);
  }, []);

  const refreshAssets = useCallback(async (projectId: string) => {
    const list = await window.api.assets.list(projectId);
    setAssets(list);
  }, []);

  useEffect(() => {
    void refreshProjects();
  }, [refreshProjects]);

  useEffect(() => {
    const off1 = window.api.scan.onProgress((p) => {
      setScanProgress(p);
      if (activeProject && p.projectId === activeProject.id) {
        void refreshAssets(activeProject.id);
      }
    });
    const off2 = window.api.catalog.onEnrichmentProgress((p) => {
      setEnrichProgress(p);
      if (activeProject && p.projectId === activeProject.id) {
        void refreshAssets(activeProject.id);
        if (selectedAssetId && p.assetId === selectedAssetId && p.status === 'ready') {
          void window.api.catalog.get(selectedAssetId).then(setSelectedEntry);
        }
      }
    });
    return () => {
      off1();
      off2();
    };
  }, [activeProject, refreshAssets, selectedAssetId]);

  useEffect(() => {
    if (selectedAssetId) {
      void window.api.catalog.get(selectedAssetId).then(setSelectedEntry);
    } else {
      setSelectedEntry(null);
    }
  }, [selectedAssetId]);

  const handleCreateProject = useCallback(async () => {
    try {
      setCatalogCreateStatus('Choose a folder...');
      const folder = await window.api.dialog.pickFolder();
      if (!folder) {
        setCatalogCreateStatus(null);
        return;
      }
      const parts = folder.split(/[\\/]/).filter(Boolean);
      const defaultName = parts[parts.length - 1] || 'Untitled Catalog';
      setPendingCatalog({ folder, defaultName, name: defaultName });
      setCatalogCreateStatus(null);
    } catch (e) {
      alert(`Could not create catalog: ${(e as Error).message}`);
      setCatalogCreateStatus(null);
    }
  }, []);

  const handleConfirmCreateProject = useCallback(async () => {
    if (!pendingCatalog) return;
    const { folder, defaultName, name } = pendingCatalog;
    try {
      setCatalogCreateStatus('Creating catalog...');
      const proj = await window.api.project.create(name.trim() || defaultName, folder);
      setPendingCatalog(null);
      await refreshProjects();
      setActiveProject(proj);
      setSelectedAssetId(null);
      setCatalogCreateStatus('Scanning assets...');
      try {
        await window.api.scan.start(proj.id);
      } catch (e) {
        alert(`Catalog was created, but scanning failed: ${(e as Error).message}`);
      }
      await refreshAssets(proj.id);
    } catch (e) {
      alert(`Could not create catalog: ${(e as Error).message}`);
    } finally {
      setCatalogCreateStatus(null);
    }
  }, [pendingCatalog, refreshAssets, refreshProjects]);

  const handleOpenProject = useCallback(
    async (projectId: string) => {
      const proj = await window.api.project.open(projectId);
      setActiveProject(proj);
      setSelectedAssetId(null);
      await refreshAssets(proj.id);
      await window.api.scan.start(proj.id);
    },
    [refreshAssets],
  );

  const handleEnrichAll = useCallback(async () => {
    if (!activeProject) return;
    await window.api.catalog.enrichAll(activeProject.id);
  }, [activeProject]);

  const handleEnrichOne = useCallback(async (assetId: string) => {
    try {
      await window.api.catalog.enrichOne(assetId);
    } catch (e) {
      alert(`Enrichment failed: ${(e as Error).message}`);
    }
  }, []);

  const handleSaveEntry = useCallback(async (entry: CatalogEntry) => {
    const updated = await window.api.catalog.update(entry);
    setSelectedEntry(updated);
  }, []);

  const selectedAsset = useMemo(
    () => assets.find((a) => a.id === selectedAssetId) ?? null,
    [assets, selectedAssetId],
  );

  const handleDeleteAsset = useCallback(async () => {
    if (!activeProject || !selectedAsset) return;
    const confirmed = window.confirm(
      `Remove "${selectedAsset.filename}" from this catalog?\n\nThis will not delete the source file, but it will be ignored on future scans for this catalog.`,
    );
    if (!confirmed) return;
    await window.api.assets.delete(selectedAsset.id);
    setSelectedAssetId(null);
    setSelectedEntry(null);
    await refreshAssets(activeProject.id);
  }, [activeProject, refreshAssets, selectedAsset]);

  const handleSetProvider = useCallback(
    async (providerId: string, model: string) => {
      if (!activeProject) return;
      const updated = await window.api.project.setActiveProvider(
        activeProject.id,
        providerId as Project['activeProvider'],
        model,
      );
      setActiveProject(updated);
      await refreshProjects();
    },
    [activeProject, refreshProjects],
  );

  const filteredAssets = useMemo(() => {
    if (assetFilter === 'processed') {
      return assets.filter((asset) => asset.status === 'ready');
    }
    if (assetFilter === 'not-processed') {
      return assets.filter((asset) => asset.status !== 'ready');
    }
    return assets;
  }, [assetFilter, assets]);

  const processedCount = assets.filter((asset) => asset.status === 'ready').length;
  const notProcessedCount = assets.length - processedCount;

  return (
    <div className="app">
      <div className="titlebar">
        <h1>AI Catalog Creator</h1>
        <div className="meta">
          {activeProject ? (
            <>
              {activeProject.activeProvider} / {activeProject.activeModel}
            </>
          ) : (
            'No catalog open'
          )}
        </div>
      </div>
      <div className="body">
        <div className="sidebar">
          <h2>Catalogs</h2>
          <ProjectSidebar
            projects={projects}
            activeId={activeProject?.id ?? null}
            onOpen={handleOpenProject}
            onNew={handleCreateProject}
            isCreating={catalogCreateStatus !== null}
          />
          {catalogCreateStatus && (
            <div style={{ color: 'var(--text-dim)', fontSize: 12, marginTop: 8 }}>
              {catalogCreateStatus}
            </div>
          )}
          <h2>Settings</h2>
          <button style={{ width: '100%' }} onClick={() => setShowProviders(true)}>
            AI Providers & API Keys
          </button>
          <button
            style={{ width: '100%', marginTop: 8 }}
            onClick={() => setShowStartupSetup(true)}
          >
            3D Asset Setup
          </button>
        </div>
        <div className="main">
          {!activeProject ? (
            <div className="empty">
              <h2>No catalog open</h2>
              <p>Create a catalog by selecting a folder of images or 3D assets.</p>
              <button className="primary" onClick={handleCreateProject}>
                {catalogCreateStatus ?? '+ New Catalog'}
              </button>
            </div>
          ) : (
            <>
              <Toolbar
                project={activeProject}
                assets={assets}
                scanProgress={scanProgress}
                enrichProgress={enrichProgress}
                onEnrichAll={handleEnrichAll}
                onSetProvider={handleSetProvider}
                onExport={() => setShowExport(true)}
                refreshToken={providerRefreshToken}
              />
              <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="asset-filter-bar">
                    <div className="segmented-control" aria-label="Asset filter">
                      <button
                        className={assetFilter === 'all' ? 'active' : ''}
                        onClick={() => setAssetFilter('all')}
                      >
                        All ({assets.length})
                      </button>
                      <button
                        className={assetFilter === 'processed' ? 'active' : ''}
                        onClick={() => setAssetFilter('processed')}
                      >
                        Processed ({processedCount})
                      </button>
                      <button
                        className={assetFilter === 'not-processed' ? 'active' : ''}
                        onClick={() => setAssetFilter('not-processed')}
                      >
                        Not processed ({notProcessedCount})
                      </button>
                    </div>
                  </div>
                  <AssetGrid
                    assets={filteredAssets}
                    selectedId={selectedAssetId}
                    onSelect={setSelectedAssetId}
                  />
                </div>
                {selectedAsset && (
                  <div style={{ width: 420, flexShrink: 0 }}>
                    <AssetDetail
                      asset={selectedAsset}
                      entry={selectedEntry}
                      onEnrich={() => handleEnrichOne(selectedAsset.id)}
                      onSave={handleSaveEntry}
                      onDelete={handleDeleteAsset}
                    />
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      {showProviders && (
        <ProvidersModal
          onClose={() => {
            setShowProviders(false);
            setProviderRefreshToken((token) => token + 1);
          }}
        />
      )}
      {showExport && activeProject && (
        <ExportModal project={activeProject} onClose={() => setShowExport(false)} />
      )}
      {pendingCatalog && (
        <div className="modal-backdrop" onClick={() => setPendingCatalog(null)}>
          <div className="modal name-modal" onClick={(e) => e.stopPropagation()}>
            <h2>Name Catalog</h2>
            <p className="modal-subtitle">{pendingCatalog.folder}</p>
            <div className="form-row">
              <label>Catalog name</label>
              <input
                value={pendingCatalog.name}
                onChange={(e) =>
                  setPendingCatalog((catalog) =>
                    catalog ? { ...catalog, name: e.target.value } : catalog,
                  )
                }
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    void handleConfirmCreateProject();
                  }
                }}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button onClick={() => setPendingCatalog(null)}>Cancel</button>
              <button
                className="primary"
                onClick={() => void handleConfirmCreateProject()}
                disabled={catalogCreateStatus !== null}
              >
                {catalogCreateStatus ?? 'Create'}
              </button>
            </div>
          </div>
        </div>
      )}
      {showStartupSetup && <StartupSetupModal onDone={() => setShowStartupSetup(false)} />}
      <Analytics />
    </div>
  );
}
