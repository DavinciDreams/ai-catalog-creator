import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import type { Asset, CatalogEntry, Project } from '../shared/types';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  assets_folder TEXT NOT NULL,
  thumbnail_folder TEXT NOT NULL,
  active_provider TEXT NOT NULL DEFAULT 'ollama',
  active_model TEXT NOT NULL DEFAULT 'qwen2.5vl:7b',
  created_at INTEGER NOT NULL,
  last_opened_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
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
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_assets_project ON assets(project_id);
CREATE INDEX IF NOT EXISTS idx_assets_status ON assets(status);

CREATE TABLE IF NOT EXISTS ignored_assets (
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
  asset_id TEXT PRIMARY KEY,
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
  FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE CASCADE
);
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

interface ProjectRow {
  id: string;
  name: string;
  assets_folder: string;
  thumbnail_folder: string;
  active_provider: string;
  active_model: string;
  created_at: number;
  last_opened_at: number;
}

interface AssetRow {
  id: string;
  project_id: string;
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
  asset_id: string;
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

function rowToProject(r: ProjectRow): Project {
  return {
    id: r.id,
    name: r.name,
    assetsFolder: r.assets_folder,
    thumbnailFolder: r.thumbnail_folder,
    dbPath: '',
    activeProvider: r.active_provider as Project['activeProvider'],
    activeModel: r.active_model,
    createdAt: r.created_at,
    lastOpenedAt: r.last_opened_at,
  };
}

function rowToAsset(r: AssetRow): Asset {
  return {
    id: r.id,
    projectId: r.project_id,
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
    assetId: r.asset_id,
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

export const projectQueries = {
  insert: (db: Database.Database, p: Project) =>
    db
      .prepare(
        `INSERT INTO projects (id, name, assets_folder, thumbnail_folder, active_provider, active_model, created_at, last_opened_at)
         VALUES (@id, @name, @assets_folder, @thumbnail_folder, @active_provider, @active_model, @created_at, @last_opened_at)`,
      )
      .run({
        id: p.id,
        name: p.name,
        assets_folder: p.assetsFolder,
        thumbnail_folder: p.thumbnailFolder,
        active_provider: p.activeProvider,
        active_model: p.activeModel,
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

export const assetQueries = {
  upsert: (db: Database.Database, a: Asset) =>
    db
      .prepare(
        `INSERT INTO assets (id, project_id, absolute_path, relative_path, filename, extension, kind, size_bytes, mtime, hash, thumbnail_path, status, error_message, created_at, updated_at)
         VALUES (@id, @project_id, @absolute_path, @relative_path, @filename, @extension, @kind, @size_bytes, @mtime, @hash, @thumbnail_path, @status, @error_message, @created_at, @updated_at)
         ON CONFLICT(absolute_path) DO UPDATE SET
           size_bytes = excluded.size_bytes,
           mtime = excluded.mtime,
           hash = excluded.hash,
           updated_at = excluded.updated_at`,
      )
      .run({
        id: a.id,
        project_id: a.projectId,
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
  deleteById: (db: Database.Database, id: string) =>
    db.prepare('DELETE FROM assets WHERE id = ?').run(id),
  ignoreAndDeleteById: (db: Database.Database, id: string) => {
    const asset = assetQueries.getById(db, id);
    if (!asset) return;
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM catalog WHERE asset_id = ?').run(id);
      db
        .prepare(
          `INSERT OR REPLACE INTO ignored_assets (project_id, absolute_path, ignored_at)
           VALUES (?, ?, ?)`,
        )
        .run(asset.projectId, asset.absolutePath, Date.now());
      db.prepare('DELETE FROM assets WHERE id = ?').run(id);
    });
    tx();
  },
  isIgnored: (db: Database.Database, projectId: string, absolutePath: string): boolean => {
    const row = db
      .prepare('SELECT 1 FROM ignored_assets WHERE project_id = ? AND absolute_path = ?')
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
};

export const catalogQueries = {
  upsert: (db: Database.Database, e: CatalogEntry) =>
    db
      .prepare(
        `INSERT INTO catalog (asset_id, title, handle, short_description, long_description, category, subcategory, tags, attributes, suggested_price, vendor, product_type, llm_provider, llm_model, llm_cost_usd, llm_duration_ms, generated_at, edited_by_user)
         VALUES (@asset_id, @title, @handle, @short_description, @long_description, @category, @subcategory, @tags, @attributes, @suggested_price, @vendor, @product_type, @llm_provider, @llm_model, @llm_cost_usd, @llm_duration_ms, @generated_at, @edited_by_user)
         ON CONFLICT(asset_id) DO UPDATE SET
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
        asset_id: e.assetId,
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
  getByAssetId: (db: Database.Database, assetId: string): CatalogEntry | null => {
    const row = db.prepare('SELECT * FROM catalog WHERE asset_id = ?').get(assetId) as CatalogRow | undefined;
    return row ? rowToCatalogEntry(row) : null;
  },
  listByProject: (db: Database.Database, projectId: string): CatalogEntry[] => {
    const rows = db
      .prepare(
        `SELECT c.* FROM catalog c
         JOIN assets a ON a.id = c.asset_id
         WHERE a.project_id = ?
         ORDER BY c.title`,
      )
      .all(projectId) as CatalogRow[];
    return rows.map(rowToCatalogEntry);
  },
};
