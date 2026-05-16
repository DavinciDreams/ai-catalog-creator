import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '../shared/ipc';
import type { IpcApi } from '../shared/ipc';

const api: IpcApi = {
  project: {
    create: (name, assetsFolder) => ipcRenderer.invoke(IPC.project.create, name, assetsFolder),
    open: (id) => ipcRenderer.invoke(IPC.project.open, id),
    list: () => ipcRenderer.invoke(IPC.project.list),
    setActiveProvider: (projectId, provider, model) =>
      ipcRenderer.invoke(IPC.project.setActiveProvider, projectId, provider, model),
  },
  scan: {
    start: (projectId) => ipcRenderer.invoke(IPC.scan.start, projectId),
    stop: (projectId) => ipcRenderer.invoke(IPC.scan.stop, projectId),
    onProgress: (cb) => {
      const handler = (_e: Electron.IpcRendererEvent, p: Parameters<typeof cb>[0]) => cb(p);
      ipcRenderer.on(IPC.scan.onProgress, handler);
      return () => ipcRenderer.removeListener(IPC.scan.onProgress, handler);
    },
  },
  assets: {
    list: (projectId) => ipcRenderer.invoke(IPC.assets.list, projectId),
    get: (assetId) => ipcRenderer.invoke(IPC.assets.get, assetId),
    delete: (assetId) => ipcRenderer.invoke(IPC.assets.delete, assetId),
    getThumbnailDataUrl: (assetId) => ipcRenderer.invoke(IPC.assets.getThumbnailDataUrl, assetId),
  },
  catalog: {
    get: (assetId) => ipcRenderer.invoke(IPC.catalog.get, assetId),
    update: (entry) => ipcRenderer.invoke(IPC.catalog.update, entry),
    enrichAll: (projectId) => ipcRenderer.invoke(IPC.catalog.enrichAll, projectId),
    enrichOne: (assetId) => ipcRenderer.invoke(IPC.catalog.enrichOne, assetId),
    onEnrichmentProgress: (cb) => {
      const handler = (_e: Electron.IpcRendererEvent, p: Parameters<typeof cb>[0]) => cb(p);
      ipcRenderer.on(IPC.catalog.onEnrichmentProgress, handler);
      return () => ipcRenderer.removeListener(IPC.catalog.onEnrichmentProgress, handler);
    },
  },
  providers: {
    list: () => ipcRenderer.invoke(IPC.providers.list),
    setApiKey: (id, key) => ipcRenderer.invoke(IPC.providers.setApiKey, id, key),
    hasApiKey: (id) => ipcRenderer.invoke(IPC.providers.hasApiKey, id),
    testConnection: (id) => ipcRenderer.invoke(IPC.providers.testConnection, id),
    listModels: (id) => ipcRenderer.invoke(IPC.providers.listModels, id),
  },
  blender: {
    status: () => ipcRenderer.invoke(IPC.blender.status),
    choose: () => ipcRenderer.invoke(IPC.blender.choose),
    install: () => ipcRenderer.invoke(IPC.blender.install),
  },
  export: {
    csv: (projectId, outPath) => ipcRenderer.invoke(IPC.export.csv, projectId, outPath),
    xlsx: (projectId, outPath) => ipcRenderer.invoke(IPC.export.xlsx, projectId, outPath),
    shopify: (projectId, outPath) => ipcRenderer.invoke(IPC.export.shopify, projectId, outPath),
  },
  dialog: {
    pickFolder: () => ipcRenderer.invoke(IPC.dialog.pickFolder),
  },
};

contextBridge.exposeInMainWorld('api', api);
