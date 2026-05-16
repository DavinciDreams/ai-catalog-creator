import type {
  Asset,
  CatalogEntry,
  EnrichmentProgress,
  Project,
  ProviderConfig,
  ProviderId,
  ScanProgress,
} from './types';

export const IPC = {
  project: {
    create: 'project:create',
    open: 'project:open',
    list: 'project:list',
    setActiveProvider: 'project:setActiveProvider',
  },
  scan: {
    start: 'scan:start',
    stop: 'scan:stop',
    onProgress: 'scan:onProgress',
  },
  assets: {
    list: 'assets:list',
    get: 'assets:get',
    delete: 'assets:delete',
    getThumbnailDataUrl: 'assets:getThumbnailDataUrl',
  },
  catalog: {
    get: 'catalog:get',
    update: 'catalog:update',
    enrichAll: 'catalog:enrichAll',
    enrichOne: 'catalog:enrichOne',
    onEnrichmentProgress: 'catalog:onEnrichmentProgress',
  },
  providers: {
    list: 'providers:list',
    setApiKey: 'providers:setApiKey',
    hasApiKey: 'providers:hasApiKey',
    testConnection: 'providers:testConnection',
    listModels: 'providers:listModels',
  },
  blender: {
    status: 'blender:status',
    choose: 'blender:choose',
    install: 'blender:install',
  },
  export: {
    csv: 'export:csv',
    xlsx: 'export:xlsx',
    shopify: 'export:shopify',
  },
  dialog: {
    pickFolder: 'dialog:pickFolder',
  },
} as const;

export interface IpcApi {
  project: {
    create: (name: string, assetsFolder: string) => Promise<Project>;
    open: (projectId: string) => Promise<Project>;
    list: () => Promise<Project[]>;
    setActiveProvider: (
      projectId: string,
      provider: ProviderId,
      model: string,
    ) => Promise<Project>;
  };
  scan: {
    start: (projectId: string) => Promise<void>;
    stop: (projectId: string) => Promise<void>;
    onProgress: (cb: (p: ScanProgress) => void) => () => void;
  };
  assets: {
    list: (projectId: string) => Promise<Asset[]>;
    get: (assetId: string) => Promise<Asset | null>;
    delete: (assetId: string) => Promise<void>;
    getThumbnailDataUrl: (assetId: string) => Promise<string | null>;
  };
  catalog: {
    get: (assetId: string) => Promise<CatalogEntry | null>;
    update: (entry: CatalogEntry) => Promise<CatalogEntry>;
    enrichAll: (projectId: string) => Promise<void>;
    enrichOne: (assetId: string) => Promise<CatalogEntry>;
    onEnrichmentProgress: (cb: (p: EnrichmentProgress) => void) => () => void;
  };
  providers: {
    list: () => Promise<ProviderConfig[]>;
    setApiKey: (providerId: ProviderId, apiKey: string) => Promise<void>;
    hasApiKey: (providerId: ProviderId) => Promise<boolean>;
    testConnection: (providerId: ProviderId) => Promise<{ ok: boolean; error?: string }>;
    listModels: (providerId: ProviderId) => Promise<string[]>;
  };
  blender: {
    status: () => Promise<{ found: boolean; path: string | null; checked: string }>;
    choose: () => Promise<{ found: boolean; path: string | null; checked: string }>;
    install: () => Promise<{ started: boolean; message: string }>;
  };
  export: {
    csv: (projectId: string, outPath: string) => Promise<string>;
    xlsx: (projectId: string, outPath: string) => Promise<string>;
    shopify: (projectId: string, outPath: string) => Promise<string>;
  };
  dialog: {
    pickFolder: () => Promise<string | null>;
  };
}

declare global {
  interface Window {
    api: IpcApi;
  }
}
