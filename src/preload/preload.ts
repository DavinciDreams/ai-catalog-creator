import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '../shared/ipc';
import type { IpcApi } from '../shared/ipc';

const api: IpcApi = {
  project: {
    create: (name, assetsFolder, imagesOnly) =>
      ipcRenderer.invoke(IPC.project.create, name, assetsFolder, imagesOnly),
    open: (id) => ipcRenderer.invoke(IPC.project.open, id),
    list: () => ipcRenderer.invoke(IPC.project.list),
    setActiveProvider: (projectId, provider, model) =>
      ipcRenderer.invoke(IPC.project.setActiveProvider, projectId, provider, model),
    setImagesOnly: (projectId, imagesOnly) =>
      ipcRenderer.invoke(IPC.project.setImagesOnly, projectId, imagesOnly),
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
  products: {
    list: (projectId) => ipcRenderer.invoke(IPC.products.list, projectId),
    get: (productId) => ipcRenderer.invoke(IPC.products.get, productId),
    delete: (productId) => ipcRenderer.invoke(IPC.products.delete, productId),
    listAssets: (productId) => ipcRenderer.invoke(IPC.products.listAssets, productId),
    listVariants: (productId) => ipcRenderer.invoke(IPC.products.listVariants, productId),
    getThumbnailDataUrl: (productId) =>
      ipcRenderer.invoke(IPC.products.getThumbnailDataUrl, productId),
    listSuggestedSiblings: (productId) =>
      ipcRenderer.invoke(IPC.products.listSuggestedSiblings, productId),
    mergeAsVariants: (keeperProductId, siblingProductIds, optionName) =>
      ipcRenderer.invoke(
        IPC.products.mergeAsVariants,
        keeperProductId,
        siblingProductIds,
        optionName,
      ),
  },
  catalog: {
    get: (productId) => ipcRenderer.invoke(IPC.catalog.get, productId),
    update: (entry) => ipcRenderer.invoke(IPC.catalog.update, entry),
    enrichAll: (projectId) => ipcRenderer.invoke(IPC.catalog.enrichAll, projectId),
    enrichOne: (productId) => ipcRenderer.invoke(IPC.catalog.enrichOne, productId),
    listVariantEntries: (productId) =>
      ipcRenderer.invoke(IPC.catalog.listVariantEntries, productId),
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
