import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import type {
  Asset,
  AssetRole,
  CatalogEntry,
  Product,
  Project,
  Variant,
  VariantCatalogEntry,
} from '../shared/types';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  assets_folder TEXT NOT NULL,
  thumbnail_folder TEXT NOT NULL,
  active_provider TEXT NOT NULL DEFAULT 'ollama',
  active_model TEXT NOT NULL DEFAULT 'qwen2.5vl:7b',
  images_only INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_opened_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  name TEXT NOT NULL,
  handle TEXT NOT NULL,
  root_path TEXT NOT NULL,
  kind TEXT NOT NULL,
  option_names TEXT NOT NULL DEFAULT '[]',
  variant_suggestion_key TEXT,
  status TEXT NOT NULL DEFAULT 'discovered',
  error_message TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_products_project ON products(project_id);
CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);
CREATE INDEX IF NOT EXISTS idx_products_suggest ON products(variant_suggestion_key);

CREATE TABLE IF NOT EXISTS variants (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  option_values TEXT NOT NULL DEFAULT '[]',
  primary_asset_id TEXT NOT NULL,
  preview_asset_id TEXT,
  sku TEXT,
  price REAL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_variants_product ON variants(product_id);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  variant_id TEXT,
  role TEXT NOT NULL,
  absolute_path TEXT NOT NULL UNIQUE,
  relative_path TEXT NOT NULL,
  filename TEXT NOT NULL,
  extension TEXT NOT NULL,
  kind TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  mtime INTEGER NOT NULL,
  hash TEXT,
  thumbnail_path TEXT,
  status TEXT NOT NULL DEFAULT 'discovered',
  error_message TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_assets_project ON assets(project_id);
CREATE INDEX IF NOT EXISTS idx_assets_product ON assets(product_id);
CREATE INDEX IF NOT EXISTS idx_assets_variant ON assets(variant_id);
CREATE INDEX IF NOT EXISTS idx_assets_role ON assets(role);

CREATE TABLE IF NOT EXISTS ignored_paths (
  project_id TEXT NOT NULL,
  absolute_path TEXT NOT NULL,
  ignored_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, absolute_path),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS catalog (
  product_id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  handle TEXT NOT NULL DEFAULT '',
  short_description TEXT NOT NULL DEFAULT '',
  long_description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  subcategory TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  attributes TEXT NOT NULL DEFAULT '{}',
  suggested_price REAL,
  vendor TEXT,
  product_type TEXT,
  llm_provider TEXT NOT NULL DEFAULT '',
  llm_model TEXT NOT NULL DEFAULT '',
  llm_cost_usd REAL,
  llm_duration_ms INTEGER,
  generated_at INTEGER NOT NULL DEFAULT 0,
  edited_by_user INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS variant_catalog (
  variant_id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  short_description TEXT NOT NULL DEFAULT '',
  long_description TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  llm_provider TEXT NOT NULL DEFAULT '',
  llm_model TEXT NOT NULL DEFAULT '',
  llm_cost_usd REAL,
  llm_duration_ms INTEGER,
  generated_at INTEGER NOT NULL DEFAULT 0,
  edited_by_user INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (variant_id) REFERENCES variants(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_variant_catalog_product ON variant_catalog(product_id);
`;

export interface AppDb {
  db: Database.Database;
  close: () => void;
}

export function openAppDb(userDataDir: string): AppDb {
  fs.mkdirSync(userDataDir, { recursive: true });
  const dbPath = path.join(userDataDir, 'catalog.db');
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  return {
    db,
    close: () => db.close(),
  };
}

// ---------------------------------------------------------------------------
// Row types
// ---------------------------------------------------------------------------

interface ProjectRow {
  id: string;
  name: string;
  assets_folder: string;
  thumbnail_folder: string;
  active_provider: string;
  active_model: string;
  images_only: number;
  created_at: number;
  last_opened_at: number;
}

interface ProductRow {
  id: string;
  project_id: string;
  name: string;
  handle: string;
  root_path: string;
  kind: string;
  option_names: string;
  variant_suggestion_key: string | null;
  status: string;
  error_message: string | null;
  created_at: number;
  updated_at: number;
}

interface VariantRow {
  id: string;
  product_id: string;
  position: number;
  option_values: string;
  primary_asset_id: string;
  preview_asset_id: string | null;
  sku: string | null;
  price: number | null;
  created_at: number;
  updated_at: number;
}

interface AssetRow {
  id: string;
  project_id: string;
  product_id: string;
  variant_id: string | null;
  role: string;
  absolute_path: string;
  relative_path: string;
  filename: string;
  extension: string;
  kind: string;
  size_bytes: number;
  mtime: number;
  hash: string | null;
  thumbnail_path: string | null;
  status: string;
  error_message: string | null;
  created_at: number;
  updated_at: number;
}

interface CatalogRow {
  product_id: string;
  title: string;
  handle: string;
  short_description: string;
  long_description: string;
  category: string;
  subcategory: string | null;
  tags: string;
  attributes: string;
  suggested_price: number | null;
  vendor: string | null;
  product_type: string | null;
  llm_provider: string;
  llm_model: string;
  llm_cost_usd: number | null;
  llm_duration_ms: number | null;
  generated_at: number;
  edited_by_user: number;
}

interface VariantCatalogRow {
  variant_id: string;
  product_id: string;
  short_description: string;
  long_description: string;
  tags: string;
  llm_provider: string;
  llm_model: string;
  llm_cost_usd: number | null;
  llm_duration_ms: number | null;
  generated_at: number;
  edited_by_user: number;
}

// ---------------------------------------------------------------------------
// Row mappers
// ---------------------------------------------------------------------------

function rowToProject(r: ProjectRow): Project {
  return {
    id: r.id,
    name: r.name,
    assetsFolder: r.assets_folder,
    thumbnailFolder: r.thumbnail_folder,
    dbPath: '',
    activeProvider: r.active_provider as Project['activeProvider'],
    activeModel: r.active_model,
    imagesOnly: r.images_only === 1,
    createdAt: r.created_at,
    lastOpenedAt: r.last_opened_at,
  };
}

function rowToProduct(r: ProductRow): Product {
  return {
    id: r.id,
    projectId: r.project_id,
    name: r.name,
    handle: r.handle,
    rootPath: r.root_path,
    kind: r.kind as Product['kind'],
    optionNames: JSON.parse(r.option_names || '[]') as string[],
    variantSuggestionKey: r.variant_suggestion_key,
    status: r.status as Product['status'],
    errorMessage: r.error_message,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function rowToVariant(r: VariantRow): Variant {
  return {
    id: r.id,
    productId: r.product_id,
    position: r.position,
    optionValues: JSON.parse(r.option_values || '[]') as string[],
    primaryAssetId: r.primary_asset_id,
    previewAssetId: r.preview_asset_id,
    sku: r.sku,
    price: r.price,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function rowToAsset(r: AssetRow): Asset {
  return {
    id: r.id,
    projectId: r.project_id,
    productId: r.product_id,
    variantId: r.variant_id,
    role: r.role as AssetRole,
    absolutePath: r.absolute_path,
    relativePath: r.relative_path,
    filename: r.filename,
    extension: r.extension,
    kind: r.kind as Asset['kind'],
    sizeBytes: r.size_bytes,
    mtime: r.mtime,
    hash: r.hash,
    thumbnailPath: r.thumbnail_path,
    status: r.status as Asset['status'],
    errorMessage: r.error_message,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function rowToCatalogEntry(r: CatalogRow): CatalogEntry {
  return {
    productId: r.product_id,
    title: r.title,
    handle: r.handle,
    shortDescription: r.short_description,
    longDescription: r.long_description,
    category: r.category,
    subcategory: r.subcategory,
    tags: JSON.parse(r.tags || '[]') as string[],
    attributes: JSON.parse(r.attributes || '{}') as Record<string, string | number | boolean | null>,
    suggestedPrice: r.suggested_price,
    vendor: r.vendor,
    productType: r.product_type,
    llmProvider: r.llm_provider,
    llmModel: r.llm_model,
    llmCostUsd: r.llm_cost_usd,
    llmDurationMs: r.llm_duration_ms,
    generatedAt: r.generated_at,
    editedByUser: r.edited_by_user === 1,
  };
}

function rowToVariantCatalog(r: VariantCatalogRow): VariantCatalogEntry {
  return {
    variantId: r.variant_id,
    productId: r.product_id,
    shortDescription: r.short_description,
    longDescription: r.long_description,
    tags: JSON.parse(r.tags || '[]') as string[],
    llmProvider: r.llm_provider,
    llmModel: r.llm_model,
    llmCostUsd: r.llm_cost_usd,
    llmDurationMs: r.llm_duration_ms,
    generatedAt: r.generated_at,
    editedByUser: r.edited_by_user === 1,
  };
}

// ---------------------------------------------------------------------------
// Query interfaces
// ---------------------------------------------------------------------------

export const projectQueries = {
  insert: (db: Database.Database, p: Project) =>
    db
      .prepare(
        `INSERT INTO projects (id, name, assets_folder, thumbnail_folder, active_provider, active_model, images_only, created_at, last_opened_at)
         VALUES (@id, @name, @assets_folder, @thumbnail_folder, @active_provider, @active_model, @images_only, @created_at, @last_opened_at)`,
      )
      .run({
        id: p.id,
        name: p.name,
        assets_folder: p.assetsFolder,
        thumbnail_folder: p.thumbnailFolder,
        active_provider: p.activeProvider,
        active_model: p.activeModel,
        images_only: p.imagesOnly ? 1 : 0,
        created_at: p.createdAt,
        last_opened_at: p.lastOpenedAt,
      }),
  getById: (db: Database.Database, id: string): Project | null => {
    const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as ProjectRow | undefined;
    return row ? rowToProject(row) : null;
  },
  list: (db: Database.Database): Project[] => {
    const rows = db.prepare('SELECT * FROM projects ORDER BY last_opened_at DESC').all() as ProjectRow[];
    return rows.map(rowToProject);
  },
  updateActiveProvider: (db: Database.Database, id: string, provider: string, model: string) =>
    db
      .prepare('UPDATE projects SET active_provider = ?, active_model = ?, last_opened_at = ? WHERE id = ?')
      .run(provider, model, Date.now(), id),
  updateImagesOnly: (db: Database.Database, id: string, imagesOnly: boolean) =>
    db
      .prepare('UPDATE projects SET images_only = ? WHERE id = ?')
      .run(imagesOnly ? 1 : 0, id),
  touchLastOpened: (db: Database.Database, id: string) =>
    db.prepare('UPDATE projects SET last_opened_at = ? WHERE id = ?').run(Date.now(), id),
};

export const settingsQueries = {
  get: (db: Database.Database, key: string): string | null => {
    const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return row?.value ?? null;
  },
  set: (db: Database.Database, key: string, value: string) =>
    db
      .prepare(
        `INSERT INTO app_settings (key, value)
         VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(key, value),
};

export const productQueries = {
  upsert: (db: Database.Database, p: Product) =>
    db
      .prepare(
        `INSERT INTO products (id, project_id, name, handle, root_path, kind, option_names, variant_suggestion_key, status, error_message, created_at, updated_at)
         VALUES (@id, @project_id, @name, @handle, @root_path, @kind, @option_names, @variant_suggestion_key, @status, @error_message, @created_at, @updated_at)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           handle = excluded.handle,
           root_path = excluded.root_path,
           kind = excluded.kind,
           option_names = excluded.option_names,
           variant_suggestion_key = excluded.variant_suggestion_key,
           updated_at = excluded.updated_at`,
      )
      .run({
        id: p.id,
        project_id: p.projectId,
        name: p.name,
        handle: p.handle,
        root_path: p.rootPath,
        kind: p.kind,
        option_names: JSON.stringify(p.optionNames),
        variant_suggestion_key: p.variantSuggestionKey,
        status: p.status,
        error_message: p.errorMessage,
        created_at: p.createdAt,
        updated_at: p.updatedAt,
      }),
  getById: (db: Database.Database, id: string): Product | null => {
    const row = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as ProductRow | undefined;
    return row ? rowToProduct(row) : null;
  },
  listByProject: (db: Database.Database, projectId: string): Product[] => {
    const rows = db
      .prepare('SELECT * FROM products WHERE project_id = ? ORDER BY name')
      .all(projectId) as ProductRow[];
    return rows.map(rowToProduct);
  },
  deleteById: (db: Database.Database, id: string) =>
    db.prepare('DELETE FROM products WHERE id = ?').run(id),
  updateStatus: (db: Database.Database, id: string, status: string, errorMessage: string | null) =>
    db
      .prepare('UPDATE products SET status = ?, error_message = ?, updated_at = ? WHERE id = ?')
      .run(status, errorMessage, Date.now(), id),
  updateOptionNames: (db: Database.Database, id: string, names: string[]) =>
    db
      .prepare('UPDATE products SET option_names = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(names), Date.now(), id),
  clearVariantSuggestionForGroup: (db: Database.Database, key: string) =>
    db
      .prepare('UPDATE products SET variant_suggestion_key = NULL, updated_at = ? WHERE variant_suggestion_key = ?')
      .run(Date.now(), key),
  listBySuggestionKey: (db: Database.Database, projectId: string, key: string): Product[] => {
    const rows = db
      .prepare('SELECT * FROM products WHERE project_id = ? AND variant_suggestion_key = ? ORDER BY name')
      .all(projectId, key) as ProductRow[];
    return rows.map(rowToProduct);
  },
};

export const variantQueries = {
  upsert: (db: Database.Database, v: Variant) =>
    db
      .prepare(
        `INSERT INTO variants (id, product_id, position, option_values, primary_asset_id, preview_asset_id, sku, price, created_at, updated_at)
         VALUES (@id, @product_id, @position, @option_values, @primary_asset_id, @preview_asset_id, @sku, @price, @created_at, @updated_at)
         ON CONFLICT(id) DO UPDATE SET
           position = excluded.position,
           option_values = excluded.option_values,
           primary_asset_id = excluded.primary_asset_id,
           preview_asset_id = excluded.preview_asset_id,
           sku = excluded.sku,
           price = excluded.price,
           updated_at = excluded.updated_at`,
      )
      .run({
        id: v.id,
        product_id: v.productId,
        position: v.position,
        option_values: JSON.stringify(v.optionValues),
        primary_asset_id: v.primaryAssetId,
        preview_asset_id: v.previewAssetId,
        sku: v.sku,
        price: v.price,
        created_at: v.createdAt,
        updated_at: v.updatedAt,
      }),
  getById: (db: Database.Database, id: string): Variant | null => {
    const row = db.prepare('SELECT * FROM variants WHERE id = ?').get(id) as VariantRow | undefined;
    return row ? rowToVariant(row) : null;
  },
  listByProduct: (db: Database.Database, productId: string): Variant[] => {
    const rows = db
      .prepare('SELECT * FROM variants WHERE product_id = ? ORDER BY position')
      .all(productId) as VariantRow[];
    return rows.map(rowToVariant);
  },
  reparent: (
    db: Database.Database,
    variantId: string,
    newProductId: string,
    newPosition: number,
    newOptionValues: string[],
  ) =>
    db
      .prepare(
        'UPDATE variants SET product_id = ?, position = ?, option_values = ?, updated_at = ? WHERE id = ?',
      )
      .run(newProductId, newPosition, JSON.stringify(newOptionValues), Date.now(), variantId),
};

export const assetQueries = {
  upsert: (db: Database.Database, a: Asset) =>
    db
      .prepare(
        `INSERT INTO assets (id, project_id, product_id, variant_id, role, absolute_path, relative_path, filename, extension, kind, size_bytes, mtime, hash, thumbnail_path, status, error_message, created_at, updated_at)
         VALUES (@id, @project_id, @product_id, @variant_id, @role, @absolute_path, @relative_path, @filename, @extension, @kind, @size_bytes, @mtime, @hash, @thumbnail_path, @status, @error_message, @created_at, @updated_at)
         ON CONFLICT(absolute_path) DO UPDATE SET
           product_id = excluded.product_id,
           variant_id = excluded.variant_id,
           role = excluded.role,
           size_bytes = excluded.size_bytes,
           mtime = excluded.mtime,
           hash = excluded.hash,
           updated_at = excluded.updated_at`,
      )
      .run({
        id: a.id,
        project_id: a.projectId,
        product_id: a.productId,
        variant_id: a.variantId,
        role: a.role,
        absolute_path: a.absolutePath,
        relative_path: a.relativePath,
        filename: a.filename,
        extension: a.extension,
        kind: a.kind,
        size_bytes: a.sizeBytes,
        mtime: a.mtime,
        hash: a.hash,
        thumbnail_path: a.thumbnailPath,
        status: a.status,
        error_message: a.errorMessage,
        created_at: a.createdAt,
        updated_at: a.updatedAt,
      }),
  getByPath: (db: Database.Database, absolutePath: string): Asset | null => {
    const row = db.prepare('SELECT * FROM assets WHERE absolute_path = ?').get(absolutePath) as AssetRow | undefined;
    return row ? rowToAsset(row) : null;
  },
  getById: (db: Database.Database, id: string): Asset | null => {
    const row = db.prepare('SELECT * FROM assets WHERE id = ?').get(id) as AssetRow | undefined;
    return row ? rowToAsset(row) : null;
  },
  listByProject: (db: Database.Database, projectId: string): Asset[] => {
    const rows = db
      .prepare('SELECT * FROM assets WHERE project_id = ? ORDER BY filename')
      .all(projectId) as AssetRow[];
    return rows.map(rowToAsset);
  },
  listByProduct: (db: Database.Database, productId: string): Asset[] => {
    const rows = db
      .prepare('SELECT * FROM assets WHERE product_id = ? ORDER BY role, filename')
      .all(productId) as AssetRow[];
    return rows.map(rowToAsset);
  },
  listByVariant: (db: Database.Database, variantId: string): Asset[] => {
    const rows = db
      .prepare('SELECT * FROM assets WHERE variant_id = ? ORDER BY role, filename')
      .all(variantId) as AssetRow[];
    return rows.map(rowToAsset);
  },
  deleteById: (db: Database.Database, id: string) =>
    db.prepare('DELETE FROM assets WHERE id = ?').run(id),
  deleteByProductId: (db: Database.Database, productId: string) =>
    db.prepare('DELETE FROM assets WHERE product_id = ?').run(productId),
  ignoreAndDeleteProduct: (db: Database.Database, productId: string) => {
    const product = productQueries.getById(db, productId);
    if (!product) return;
    const assets = assetQueries.listByProduct(db, productId);
    const tx = db.transaction(() => {
      for (const a of assets) {
        db
          .prepare(
            `INSERT OR REPLACE INTO ignored_paths (project_id, absolute_path, ignored_at)
             VALUES (?, ?, ?)`,
          )
          .run(a.projectId, a.absolutePath, Date.now());
      }
      db.prepare('DELETE FROM catalog WHERE product_id = ?').run(productId);
      db.prepare('DELETE FROM variant_catalog WHERE product_id = ?').run(productId);
      db.prepare('DELETE FROM products WHERE id = ?').run(productId);
    });
    tx();
  },
  isIgnored: (db: Database.Database, projectId: string, absolutePath: string): boolean => {
    const row = db
      .prepare('SELECT 1 FROM ignored_paths WHERE project_id = ? AND absolute_path = ?')
      .get(projectId, absolutePath);
    return Boolean(row);
  },
  updateStatus: (db: Database.Database, id: string, status: string, errorMessage: string | null) =>
    db
      .prepare('UPDATE assets SET status = ?, error_message = ?, updated_at = ? WHERE id = ?')
      .run(status, errorMessage, Date.now(), id),
  updateThumbnail: (db: Database.Database, id: string, thumbnailPath: string) =>
    db
      .prepare('UPDATE assets SET thumbnail_path = ?, updated_at = ? WHERE id = ?')
      .run(thumbnailPath, Date.now(), id),
  reparentByProduct: (
    db: Database.Database,
    fromProductId: string,
    toProductId: string,
  ) =>
    db
      .prepare('UPDATE assets SET product_id = ?, updated_at = ? WHERE product_id = ?')
      .run(toProductId, Date.now(), fromProductId),
};

export const catalogQueries = {
  upsert: (db: Database.Database, e: CatalogEntry) =>
    db
      .prepare(
        `INSERT INTO catalog (product_id, title, handle, short_description, long_description, category, subcategory, tags, attributes, suggested_price, vendor, product_type, llm_provider, llm_model, llm_cost_usd, llm_duration_ms, generated_at, edited_by_user)
         VALUES (@product_id, @title, @handle, @short_description, @long_description, @category, @subcategory, @tags, @attributes, @suggested_price, @vendor, @product_type, @llm_provider, @llm_model, @llm_cost_usd, @llm_duration_ms, @generated_at, @edited_by_user)
         ON CONFLICT(product_id) DO UPDATE SET
           title = excluded.title,
           handle = excluded.handle,
           short_description = excluded.short_description,
           long_description = excluded.long_description,
           category = excluded.category,
           subcategory = excluded.subcategory,
           tags = excluded.tags,
           attributes = excluded.attributes,
           suggested_price = excluded.suggested_price,
           vendor = excluded.vendor,
           product_type = excluded.product_type,
           llm_provider = excluded.llm_provider,
           llm_model = excluded.llm_model,
           llm_cost_usd = excluded.llm_cost_usd,
           llm_duration_ms = excluded.llm_duration_ms,
           generated_at = excluded.generated_at,
           edited_by_user = excluded.edited_by_user`,
      )
      .run({
        product_id: e.productId,
        title: e.title,
        handle: e.handle,
        short_description: e.shortDescription,
        long_description: e.longDescription,
        category: e.category,
        subcategory: e.subcategory,
        tags: JSON.stringify(e.tags),
        attributes: JSON.stringify(e.attributes),
        suggested_price: e.suggestedPrice,
        vendor: e.vendor,
        product_type: e.productType,
        llm_provider: e.llmProvider,
        llm_model: e.llmModel,
        llm_cost_usd: e.llmCostUsd,
        llm_duration_ms: e.llmDurationMs,
        generated_at: e.generatedAt,
        edited_by_user: e.editedByUser ? 1 : 0,
      }),
  getByProductId: (db: Database.Database, productId: string): CatalogEntry | null => {
    const row = db.prepare('SELECT * FROM catalog WHERE product_id = ?').get(productId) as CatalogRow | undefined;
    return row ? rowToCatalogEntry(row) : null;
  },
  listByProject: (db: Database.Database, projectId: string): CatalogEntry[] => {
    const rows = db
      .prepare(
        `SELECT c.* FROM catalog c
         JOIN products p ON p.id = c.product_id
         WHERE p.project_id = ?
         ORDER BY c.title`,
      )
      .all(projectId) as CatalogRow[];
    return rows.map(rowToCatalogEntry);
  },
};

export const variantCatalogQueries = {
  upsert: (db: Database.Database, e: VariantCatalogEntry) =>
    db
      .prepare(
        `INSERT INTO variant_catalog (variant_id, product_id, short_description, long_description, tags, llm_provider, llm_model, llm_cost_usd, llm_duration_ms, generated_at, edited_by_user)
         VALUES (@variant_id, @product_id, @short_description, @long_description, @tags, @llm_provider, @llm_model, @llm_cost_usd, @llm_duration_ms, @generated_at, @edited_by_user)
         ON CONFLICT(variant_id) DO UPDATE SET
           short_description = excluded.short_description,
           long_description = excluded.long_description,
           tags = excluded.tags,
           llm_provider = excluded.llm_provider,
           llm_model = excluded.llm_model,
           llm_cost_usd = excluded.llm_cost_usd,
           llm_duration_ms = excluded.llm_duration_ms,
           generated_at = excluded.generated_at,
           edited_by_user = excluded.edited_by_user`,
      )
      .run({
        variant_id: e.variantId,
        product_id: e.productId,
        short_description: e.shortDescription,
        long_description: e.longDescription,
        tags: JSON.stringify(e.tags),
        llm_provider: e.llmProvider,
        llm_model: e.llmModel,
        llm_cost_usd: e.llmCostUsd,
        llm_duration_ms: e.llmDurationMs,
        generated_at: e.generatedAt,
        edited_by_user: e.editedByUser ? 1 : 0,
      }),
  getByVariantId: (db: Database.Database, variantId: string): VariantCatalogEntry | null => {
    const row = db.prepare('SELECT * FROM variant_catalog WHERE variant_id = ?').get(variantId) as
      | VariantCatalogRow
      | undefined;
    return row ? rowToVariantCatalog(row) : null;
  },
  listByProduct: (db: Database.Database, productId: string): VariantCatalogEntry[] => {
    const rows = db
      .prepare('SELECT * FROM variant_catalog WHERE product_id = ?')
      .all(productId) as VariantCatalogRow[];
    return rows.map(rowToVariantCatalog);
  },
};
