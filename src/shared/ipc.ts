import type {
  Asset,
  CatalogEntry,
  EnrichmentProgress,
  Product,
  Project,
  ProviderConfig,
  ProviderId,
  ScanProgress,
  Variant,
  VariantCatalogEntry,
} from './types';

export const IPC = {
  project: {
    create: 'project:create',
    open: 'project:open',
    list: 'project:list',
    setActiveProvider: 'project:setActiveProvider',
    setImagesOnly: 'project:setImagesOnly',
  },
  scan: {
    start: 'scan:start',
    stop: 'scan:stop',
    onProgress: 'scan:onProgress',
  },
  products: {
    list: 'products:list',
    get: 'products:get',
    delete: 'products:delete',
    listAssets: 'products:listAssets',
    listVariants: 'products:listVariants',
    getThumbnailDataUrl: 'products:getThumbnailDataUrl',
    listSuggestedSiblings: 'products:listSuggestedSiblings',
    mergeAsVariants: 'products:mergeAsVariants',
  },
  catalog: {
    get: 'catalog:get',
    update: 'catalog:update',
    enrichAll: 'catalog:enrichAll',
    enrichOne: 'catalog:enrichOne',
    listVariantEntries: 'catalog:listVariantEntries',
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
    create: (name: string, assetsFolder: string, imagesOnly: boolean) => Promise<Project>;
    open: (projectId: string) => Promise<Project>;
    list: () => Promise<Project[]>;
    setActiveProvider: (
      projectId: string,
      provider: ProviderId,
      model: string,
    ) => Promise<Project>;
    setImagesOnly: (projectId: string, imagesOnly: boolean) => Promise<Project>;
  };
  scan: {
    start: (projectId: string) => Promise<void>;
    stop: (projectId: string) => Promise<void>;
    onProgress: (cb: (p: ScanProgress) => void) => () => void;
  };
  products: {
    list: (projectId: string) => Promise<Product[]>;
    get: (productId: string) => Promise<Product | null>;
    delete: (productId: string) => Promise<void>;
    listAssets: (productId: string) => Promise<Asset[]>;
    listVariants: (productId: string) => Promise<Variant[]>;
    getThumbnailDataUrl: (productId: string) => Promise<string | null>;
    // Returns OTHER products in the same suggestion group (excluding the given productId).
    // Empty list if the product has no variantSuggestionKey or no siblings remain.
    listSuggestedSiblings: (productId: string) => Promise<Product[]>;
    // Merge sibling products into the given keeper product as additional variants.
    // optionName is what the merged product's options will be called (e.g. "Material").
    // Each variant's optionValue is derived from the sibling product name (or kept if
    // the keeper already had variants with named options).
    mergeAsVariants: (
      keeperProductId: string,
      siblingProductIds: string[],
      optionName: string,
    ) => Promise<Product>;
  };
  catalog: {
    get: (productId: string) => Promise<CatalogEntry | null>;
    update: (entry: CatalogEntry) => Promise<CatalogEntry | null>;
    enrichAll: (projectId: string) => Promise<void>;
    enrichOne: (productId: string) => Promise<CatalogEntry>;
    listVariantEntries: (productId: string) => Promise<VariantCatalogEntry[]>;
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
