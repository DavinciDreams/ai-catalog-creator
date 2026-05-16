import { app, BrowserWindow, dialog, ipcMain, protocol, net, shell } from 'electron';
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { randomUUID as uuid } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { openAppDb, projectQueries, assetQueries, catalogQueries, settingsQueries } from './db';
import { AssetScanner } from './scanner';
import { KeyStore } from './keystore';
import { createProvider, PROVIDER_META, getProviderMeta } from './providers/registry';
import { enrichAll, enrichOne } from './enrichment';
import { exportGenericCsv, type ExportRow } from './exporters/csv';
import { exportShopifyCsv } from './exporters/shopify';
import { exportXlsx } from './exporters/xlsx';
import { describeMissingShopifyFields, isShopifyReady } from './catalogQuality';
import { findBlender, getBlenderSearchSummary, setConfiguredBlenderPath } from './workers/blenderRender';
import { IPC } from '../shared/ipc';
import type {
  EnrichmentProgress,
  Project,
  ProviderConfig,
  ProviderId,
  ScanProgress,
} from '../shared/types';

const devServerUrl = process.env.ELECTRON_RENDERER_URL;
const isDev = Boolean(devServerUrl);

let mainWindow: BrowserWindow | null = null;
let appDb: ReturnType<typeof openAppDb> | null = null;
let keyStore: KeyStore | null = null;
const activeScanners = new Map<string, AssetScanner>();

function reconcileCatalogReadiness(projectId: string): void {
  if (!appDb) return;
  const db = appDb.db;
  for (const asset of assetQueries.listByProject(db, projectId)) {
    if (asset.status !== 'ready') continue;
    const entry = catalogQueries.getByAssetId(db, asset.id);
    if (!isShopifyReady(entry)) {
      assetQueries.updateStatus(db, asset.id, 'error', describeMissingShopifyFields(entry));
    }
  }
}

function getThumbnailRoot(): string {
  return path.join(app.getPath('userData'), 'thumbnails');
}

function getBlenderScriptPath(): string {
  const localScript = path.join(__dirname, '..', '..', 'resources', 'blender', 'render_turntable.py');
  if (fs.existsSync(localScript)) {
    return localScript;
  }
  return path.join(process.resourcesPath, 'resources', 'blender', 'render_turntable.py');
}

function getOllamaBaseUrl(): string {
  return process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434';
}

function getEnrichmentConcurrency(provider: ProviderId): number {
  if (provider === 'ollama') return Number(process.env.OLLAMA_CONCURRENCY ?? 1);
  if (provider === 'nemotron') return Number(process.env.NEMOTRON_CONCURRENCY ?? 4);
  return Number(process.env.ENRICHMENT_CONCURRENCY ?? 3);
}

function broadcast<T>(channel: string, payload: T): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function blenderStatus(): { found: boolean; path: string | null; checked: string } {
  const foundPath = findBlender();
  return {
    found: Boolean(foundPath),
    path: foundPath,
    checked: getBlenderSearchSummary(),
  };
}

async function createMainWindow(): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 700,
    title: 'AI Catalog Creator',
    backgroundColor: '#0f1116',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (devServerUrl) {
    await mainWindow.loadURL(devServerUrl);
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    await mainWindow.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpc(): void {
  const db = appDb!.db;
  const ks = keyStore!;

  ipcMain.handle(IPC.dialog.pickFolder, async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: 'Choose a folder of catalog assets',
      buttonLabel: 'Create Catalog',
      properties: ['openDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle(IPC.project.create, async (_e, name: string, assetsFolder: string) => {
    if (!fs.existsSync(assetsFolder)) {
      throw new Error(`Folder does not exist: ${assetsFolder}`);
    }
    const id = uuid();
    const now = Date.now();
    const project: Project = {
      id,
      name,
      assetsFolder,
      thumbnailFolder: path.join(getThumbnailRoot(), id),
      dbPath: '',
      activeProvider: 'ollama',
      activeModel: getProviderMeta('ollama').defaultModel,
      createdAt: now,
      lastOpenedAt: now,
    };
    projectQueries.insert(db, project);
    return project;
  });

  ipcMain.handle(IPC.project.open, async (_e, projectId: string) => {
    const p = projectQueries.getById(db, projectId);
    if (!p) throw new Error(`Project not found: ${projectId}`);
    reconcileCatalogReadiness(projectId);
    projectQueries.touchLastOpened(db, projectId);
    return p;
  });

  ipcMain.handle(IPC.project.list, async () => projectQueries.list(db));

  ipcMain.handle(
    IPC.project.setActiveProvider,
    async (_e, projectId: string, provider: ProviderId, model: string) => {
      projectQueries.updateActiveProvider(db, projectId, provider, model);
      const p = projectQueries.getById(db, projectId);
      if (!p) throw new Error('Project not found');
      return p;
    },
  );

  ipcMain.handle(IPC.scan.start, async (_e, projectId: string) => {
    const project = projectQueries.getById(db, projectId);
    if (!project) throw new Error('Project not found');
    const existing = activeScanners.get(projectId);
    if (existing) await existing.stop();
    const scanner = new AssetScanner({
      projectId,
      rootFolder: project.assetsFolder,
      db,
      onProgress: (p: ScanProgress) => broadcast(IPC.scan.onProgress, p),
      onAssetAdded: () => {},
      onAssetRemoved: () => {},
    });
    activeScanners.set(projectId, scanner);
    await scanner.fullScan();
    scanner.startWatching();
  });

  ipcMain.handle(IPC.scan.stop, async (_e, projectId: string) => {
    const s = activeScanners.get(projectId);
    if (s) {
      await s.stop();
      activeScanners.delete(projectId);
    }
  });

  ipcMain.handle(IPC.assets.list, async (_e, projectId: string) => {
    reconcileCatalogReadiness(projectId);
    return assetQueries.listByProject(db, projectId);
  });

  ipcMain.handle(IPC.assets.get, async (_e, assetId: string) =>
    assetQueries.getById(db, assetId),
  );

  ipcMain.handle(IPC.assets.delete, async (_e, assetId: string) => {
    assetQueries.ignoreAndDeleteById(db, assetId);
  });

  ipcMain.handle(IPC.assets.getThumbnailDataUrl, async (_e, assetId: string) => {
    const asset = assetQueries.getById(db, assetId);
    if (!asset?.thumbnailPath || !fs.existsSync(asset.thumbnailPath)) return null;
    const buf = fs.readFileSync(asset.thumbnailPath);
    const ext = path.extname(asset.thumbnailPath).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : 'image/jpeg';
    return `data:${mime};base64,${buf.toString('base64')}`;
  });

  ipcMain.handle(IPC.catalog.get, async (_e, assetId: string) =>
    catalogQueries.getByAssetId(db, assetId),
  );

  ipcMain.handle(IPC.catalog.update, async (_e, entry) => {
    catalogQueries.upsert(db, { ...entry, editedByUser: true });
    return catalogQueries.getByAssetId(db, entry.assetId);
  });

  ipcMain.handle(IPC.catalog.enrichAll, async (_e, projectId: string) => {
    const project = projectQueries.getById(db, projectId);
    if (!project) throw new Error('Project not found');
    const provider = createProvider(project.activeProvider, {
      getApiKey: (id) => ks.getKey(id),
      getOllamaBaseUrl,
    });
    void enrichAll({
      db,
      project,
      provider,
      model: project.activeModel,
      thumbnailRoot: getThumbnailRoot(),
      blenderScriptPath: getBlenderScriptPath(),
      concurrency: getEnrichmentConcurrency(project.activeProvider),
      onProgress: (p: EnrichmentProgress) => broadcast(IPC.catalog.onEnrichmentProgress, p),
    }).catch((err) => {
      broadcast(IPC.catalog.onEnrichmentProgress, {
        projectId,
        assetId: '',
        status: 'error',
        message: (err as Error).message,
        completed: 0,
        total: 0,
      });
    });
  });

  ipcMain.handle(IPC.catalog.enrichOne, async (_e, assetId: string) => {
    const asset = assetQueries.getById(db, assetId);
    if (!asset) throw new Error('Asset not found');
    const project = projectQueries.getById(db, asset.projectId);
    if (!project) throw new Error('Project not found');
    const provider = createProvider(project.activeProvider, {
      getApiKey: (id) => ks.getKey(id),
      getOllamaBaseUrl,
    });
    return enrichOne(
      {
        db,
        project,
        provider,
        model: project.activeModel,
        thumbnailRoot: getThumbnailRoot(),
        blenderScriptPath: getBlenderScriptPath(),
        onProgress: (p) => broadcast(IPC.catalog.onEnrichmentProgress, p),
      },
      assetId,
    );
  });

  ipcMain.handle(IPC.providers.list, async (): Promise<ProviderConfig[]> => {
    return PROVIDER_META.map((m) => ({
      id: m.id,
      enabled: !m.requiresApiKey || ks.hasKey(m.id),
      apiKeyRef: ks.hasKey(m.id) ? 'stored' : null,
      baseUrl: null,
      defaultModel: m.defaultModel,
    }));
  });

  ipcMain.handle(IPC.providers.setApiKey, async (_e, providerId: ProviderId, apiKey: string) => {
    ks.setKey(providerId, apiKey);
  });

  ipcMain.handle(IPC.providers.hasApiKey, async (_e, providerId: ProviderId) =>
    ks.hasKey(providerId),
  );

  ipcMain.handle(IPC.providers.testConnection, async (_e, providerId: ProviderId) => {
    const provider = createProvider(providerId, {
      getApiKey: (id) => ks.getKey(id),
      getOllamaBaseUrl,
    });
    return provider.testConnection();
  });

  ipcMain.handle(IPC.providers.listModels, async (_e, providerId: ProviderId) => {
    try {
      const provider = createProvider(providerId, {
        getApiKey: (id) => ks.getKey(id),
        getOllamaBaseUrl,
      });
      const live = await provider.listModels();
      if (live.length > 0) return live;
    } catch {}
    return getProviderMeta(providerId).defaultModels;
  });

  ipcMain.handle(IPC.blender.status, async () => blenderStatus());

  ipcMain.handle(IPC.blender.choose, async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: 'Choose blender executable',
      buttonLabel: 'Use Blender',
      properties: ['openFile'],
      filters:
        process.platform === 'win32'
          ? [{ name: 'Blender executable', extensions: ['exe'] }]
          : [{ name: 'Blender executable', extensions: ['*'] }],
    });
    if (result.canceled || result.filePaths.length === 0) return blenderStatus();
    const blenderPath = result.filePaths[0];
    settingsQueries.set(db, 'blenderPath', blenderPath);
    setConfiguredBlenderPath(blenderPath);
    return blenderStatus();
  });

  ipcMain.handle(IPC.blender.install, async () => {
    if (process.platform === 'win32') {
      return await new Promise<{ started: boolean; message: string }>((resolve) => {
        const child = spawn(
          'winget',
          ['install', '--id', 'BlenderFoundation.Blender', '-e', '--source', 'winget'],
          {
            detached: true,
            stdio: 'ignore',
            windowsHide: false,
          },
        );
        child.once('spawn', () => {
          child.unref();
          resolve({ started: true, message: 'Started Blender installer with winget.' });
        });
        child.once('error', () => {
          void shell.openExternal('https://www.blender.org/download/');
          resolve({
            started: false,
            message: 'Could not start winget. Opened Blender download page instead.',
          });
        });
      });
    }
    await shell.openExternal('https://www.blender.org/download/');
    return { started: true, message: 'Opened Blender download page.' };
  });

  function gatherRows(projectId: string): ExportRow[] {
    reconcileCatalogReadiness(projectId);
    const assets = assetQueries.listByProject(db, projectId);
    return assets.map((asset) => ({
      asset,
      entry: catalogQueries.getByAssetId(db, asset.id),
    }));
  }

  ipcMain.handle(IPC.export.csv, async (_e, projectId: string, outPath: string) => {
    return exportGenericCsv(gatherRows(projectId), outPath);
  });

  ipcMain.handle(IPC.export.xlsx, async (_e, projectId: string, outPath: string) => {
    return exportXlsx(gatherRows(projectId), outPath);
  });

  ipcMain.handle(IPC.export.shopify, async (_e, projectId: string, outPath: string) => {
    return exportShopifyCsv(gatherRows(projectId), outPath);
  });
}

app.whenReady().then(async () => {
  protocol.handle('thumb', async (request) => {
    const url = new URL(request.url);
    const filePath = decodeURIComponent(url.pathname.replace(/^\//, ''));
    if (!fs.existsSync(filePath)) {
      return new Response('Not found', { status: 404 });
    }
    return net.fetch(pathToFileURL(filePath).toString());
  });

  const userData = app.getPath('userData');
  appDb = openAppDb(userData);
  setConfiguredBlenderPath(settingsQueries.get(appDb.db, 'blenderPath'));
  keyStore = new KeyStore(userData);
  registerIpc();
  await createMainWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    for (const [, s] of activeScanners) void s.stop();
    activeScanners.clear();
    appDb?.close();
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    void createMainWindow();
  }
});
