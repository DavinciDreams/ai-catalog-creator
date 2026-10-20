import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Analytics } from '@vercel/analytics/react';
import type {
  CatalogEntry,
  EnrichmentProgress,
  Product,
  Project,
  ScanProgress,
} from '../shared/types';
import { ProjectSidebar } from './components/ProjectSidebar';
import { ProductGrid } from './components/AssetGrid';
import { ProductDetail } from './components/AssetDetail';
import { ProvidersModal } from './components/ProvidersModal';
import { ExportModal } from './components/ExportModal';
import { Toolbar } from './components/Toolbar';
import { StartupSetupModal } from './components/StartupSetupModal';

type ProductFilter = 'all' | 'processed' | 'not-processed';

export function App(): JSX.Element {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<CatalogEntry | null>(null);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [enrichProgress, setEnrichProgress] = useState<EnrichmentProgress | null>(null);
  const [showProviders, setShowProviders] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [providerRefreshToken, setProviderRefreshToken] = useState(0);
  const [catalogCreateStatus, setCatalogCreateStatus] = useState<string | null>(null);
  const [productFilter, setProductFilter] = useState<ProductFilter>('all');
  const [showStartupSetup, setShowStartupSetup] = useState(
    () => window.localStorage.getItem('aiCatalogCreator.startupSetupComplete') !== 'true',
  );
  const [pendingCatalog, setPendingCatalog] = useState<{
    folder: string;
    defaultName: string;
    name: string;
    imagesOnly: boolean;
  } | null>(null);

  const refreshProjects = useCallback(async () => {
    const list = await window.api.project.list();
    setProjects(list);
  }, []);

  const refreshProducts = useCallback(async (projectId: string) => {
    const list = await window.api.products.list(projectId);
    setProducts(list);
  }, []);

  useEffect(() => {
    void refreshProjects();
  }, [refreshProjects]);

  useEffect(() => {
    const off1 = window.api.scan.onProgress((p) => {
      setScanProgress(p);
      if (activeProject && p.projectId === activeProject.id) {
        void refreshProducts(activeProject.id);
      }
    });
    const off2 = window.api.catalog.onEnrichmentProgress((p) => {
      setEnrichProgress(p);
      if (activeProject && p.projectId === activeProject.id) {
        void refreshProducts(activeProject.id);
        if (selectedProductId && p.productId === selectedProductId && p.status === 'ready') {
          void window.api.catalog.get(selectedProductId).then(setSelectedEntry);
        }
      }
    });
    return () => {
      off1();
      off2();
    };
  }, [activeProject, refreshProducts, selectedProductId]);

  useEffect(() => {
    if (selectedProductId) {
      void window.api.catalog.get(selectedProductId).then(setSelectedEntry);
    } else {
      setSelectedEntry(null);
    }
  }, [selectedProductId]);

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
      const savedMode = window.localStorage.getItem('aiCatalogCreator.assetMode');
      const imagesOnly = savedMode === 'images';
      setPendingCatalog({ folder, defaultName, name: defaultName, imagesOnly });
      setCatalogCreateStatus(null);
    } catch (e) {
      alert(`Could not create catalog: ${(e as Error).message}`);
      setCatalogCreateStatus(null);
    }
  }, []);

  const handleConfirmCreateProject = useCallback(async () => {
    if (!pendingCatalog) return;
    const { folder, defaultName, name, imagesOnly } = pendingCatalog;
    try {
      setCatalogCreateStatus('Creating catalog...');
      const proj = await window.api.project.create(
        name.trim() || defaultName,
        folder,
        imagesOnly,
      );
      setPendingCatalog(null);
      await refreshProjects();
      setActiveProject(proj);
      setSelectedProductId(null);
      setCatalogCreateStatus('Scanning assets...');
      try {
        await window.api.scan.start(proj.id);
      } catch (e) {
        alert(`Catalog was created, but scanning failed: ${(e as Error).message}`);
      }
      await refreshProducts(proj.id);
    } catch (e) {
      alert(`Could not create catalog: ${(e as Error).message}`);
    } finally {
      setCatalogCreateStatus(null);
    }
  }, [pendingCatalog, refreshProducts, refreshProjects]);

  const handleOpenProject = useCallback(
    async (projectId: string) => {
      const proj = await window.api.project.open(projectId);
      setActiveProject(proj);
      setSelectedProductId(null);
      await refreshProducts(proj.id);
      await window.api.scan.start(proj.id);
    },
    [refreshProducts],
  );

  const handleEnrichAll = useCallback(async () => {
    if (!activeProject) return;
    await window.api.catalog.enrichAll(activeProject.id);
  }, [activeProject]);

  const handleEnrichOne = useCallback(async (productId: string) => {
    try {
      await window.api.catalog.enrichOne(productId);
    } catch (e) {
      alert(`Enrichment failed: ${(e as Error).message}`);
    }
  }, []);

  const handleSaveEntry = useCallback(async (entry: CatalogEntry) => {
    const updated = await window.api.catalog.update(entry);
    setSelectedEntry(updated);
  }, []);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? null,
    [products, selectedProductId],
  );

  const handleDeleteProduct = useCallback(async () => {
    if (!activeProject || !selectedProduct) return;
    const confirmed = window.confirm(
      `Remove "${selectedProduct.name}" from this catalog?\n\nThis will not delete the source files, but they will be ignored on future scans for this catalog.`,
    );
    if (!confirmed) return;
    await window.api.products.delete(selectedProduct.id);
    setSelectedProductId(null);
    setSelectedEntry(null);
    await refreshProducts(activeProject.id);
  }, [activeProject, refreshProducts, selectedProduct]);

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

  const handleSetImagesOnly = useCallback(
    async (imagesOnly: boolean) => {
      if (!activeProject) return;
      const updated = await window.api.project.setImagesOnly(activeProject.id, imagesOnly);
      setActiveProject(updated);
      // Persist the choice as the new default for newly-created catalogs.
      window.localStorage.setItem('aiCatalogCreator.assetMode', imagesOnly ? 'images' : 'images-3d');
      await refreshProducts(activeProject.id);
    },
    [activeProject, refreshProducts],
  );

  const filteredProducts = useMemo(() => {
    if (productFilter === 'processed') {
      return products.filter((p) => p.status === 'ready');
    }
    if (productFilter === 'not-processed') {
      return products.filter((p) => p.status !== 'ready');
    }
    return products;
  }, [productFilter, products]);

  const processedCount = products.filter((p) => p.status === 'ready').length;
  const notProcessedCount = products.length - processedCount;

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
                products={products}
                scanProgress={scanProgress}
                enrichProgress={enrichProgress}
                onEnrichAll={handleEnrichAll}
                onSetProvider={handleSetProvider}
                onSetImagesOnly={handleSetImagesOnly}
                onExport={() => setShowExport(true)}
                refreshToken={providerRefreshToken}
              />
              <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="asset-filter-bar">
                    <div className="segmented-control" aria-label="Product filter">
                      <button
                        className={productFilter === 'all' ? 'active' : ''}
                        onClick={() => setProductFilter('all')}
                      >
                        All ({products.length})
                      </button>
                      <button
                        className={productFilter === 'processed' ? 'active' : ''}
                        onClick={() => setProductFilter('processed')}
                      >
                        Processed ({processedCount})
                      </button>
                      <button
                        className={productFilter === 'not-processed' ? 'active' : ''}
                        onClick={() => setProductFilter('not-processed')}
                      >
                        Not processed ({notProcessedCount})
                      </button>
                    </div>
                  </div>
                  <ProductGrid
                    products={filteredProducts}
                    selectedId={selectedProductId}
                    onSelect={setSelectedProductId}
                  />
                </div>
                {selectedProduct && (
                  <div style={{ width: 420, flexShrink: 0 }}>
                    <ProductDetail
                      product={selectedProduct}
                      entry={selectedEntry}
                      onEnrich={() => handleEnrichOne(selectedProduct.id)}
                      onSave={handleSaveEntry}
                      onDelete={handleDeleteProduct}
                      onMerged={() => {
                        if (activeProject) void refreshProducts(activeProject.id);
                      }}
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
            <div className="form-row" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                id="pending-images-only"
                type="checkbox"
                checked={pendingCatalog.imagesOnly}
                onChange={(e) =>
                  setPendingCatalog((catalog) =>
                    catalog ? { ...catalog, imagesOnly: e.target.checked } : catalog,
                  )
                }
              />
              <label htmlFor="pending-images-only" style={{ margin: 0 }}>
                Images only (skip 3D scanning &amp; Blender)
              </label>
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
