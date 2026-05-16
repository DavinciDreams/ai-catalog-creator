import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';

function makeLimit(concurrency: number): <T>(fn: () => Promise<T>) => Promise<T> {
  let active = 0;
  const queue: Array<() => void> = [];
  const next = () => {
    if (active >= concurrency) return;
    const task = queue.shift();
    if (task) {
      active += 1;
      task();
    }
  };
  return <T>(fn: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const run = () => {
        fn()
          .then(resolve, reject)
          .finally(() => {
            active -= 1;
            next();
          });
      };
      queue.push(run);
      next();
    });
}
import type { Asset, CatalogEntry, EnrichmentProgress, Project, ProviderId } from '../shared/types';
import { assetQueries, catalogQueries } from './db';
import { imageToBuffer, imageToJpegBuffer } from './thumbnails';
import { renderTurntable } from './workers/blenderRender';
import { CATALOG_SYSTEM_PROMPT, buildUserPrompt } from './prompts';
import type { VisionProvider, VisionRequest } from './providers/types';
import { describeMissingShopifyFields, isShopifyReady } from './catalogQuality';

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

interface RawCatalogJson {
  title?: unknown;
  handle?: unknown;
  short_description?: unknown;
  long_description?: unknown;
  category?: unknown;
  subcategory?: unknown;
  tags?: unknown;
  attributes?: unknown;
  suggested_price_usd?: unknown;
  vendor?: unknown;
  product_type?: unknown;
}

type PreparedImage = { buffer: Buffer; mimeType: string; thumbnailPath: string | null };

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}
function asStringOrNull(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}
function asNumberOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === 'string');
}
function asAttributes(v: unknown): Record<string, string | number | boolean | null> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: Record<string, string | number | boolean | null> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (val === null || typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      out[k] = val;
    }
  }
  return out;
}

function jsonToCatalogEntry(
  json: unknown,
  asset: Asset,
  providerId: ProviderId,
  model: string,
  durationMs: number,
  costUsd: number | null,
): CatalogEntry {
  const r = (json ?? {}) as RawCatalogJson;
  const fallbackTitle = asset.filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  const title = asString(r.title, fallbackTitle).trim() || fallbackTitle;
  const handle = asString(r.handle).trim() || slugify(title);
  return {
    assetId: asset.id,
    title,
    handle,
    shortDescription: asString(r.short_description),
    longDescription: asString(r.long_description),
    category: asString(r.category, 'Uncategorized'),
    subcategory: asStringOrNull(r.subcategory),
    tags: asStringArray(r.tags),
    attributes: asAttributes(r.attributes),
    suggestedPrice: asNumberOrNull(r.suggested_price_usd),
    vendor: asStringOrNull(r.vendor),
    productType: asStringOrNull(r.product_type) ?? 'Product',
    llmProvider: providerId,
    llmModel: model,
    llmCostUsd: costUsd,
    llmDurationMs: durationMs,
    generatedAt: Date.now(),
    editedByUser: false,
  };
}

export interface EnrichmentDeps {
  db: Database.Database;
  project: Project;
  provider: VisionProvider;
  model: string;
  thumbnailRoot: string;
  blenderScriptPath: string;
  concurrency?: number;
  onProgress?: (p: EnrichmentProgress) => void;
}

async function prepareImagesForAsset(
  asset: Asset,
  thumbnailRoot: string,
  blenderScriptPath: string,
  format: 'png' | 'jpeg' = 'png',
): Promise<PreparedImage[]> {
  if (asset.kind === 'image') {
    const { buffer, mimeType } =
      format === 'png'
        ? await imageToBuffer(asset.absolutePath)
        : await imageToJpegBuffer(asset.absolutePath);
    const thumbDir = path.join(thumbnailRoot, asset.projectId);
    fs.mkdirSync(thumbDir, { recursive: true });
    const thumbPath = path.join(thumbDir, `${asset.id}.${format === 'png' ? 'png' : 'jpg'}`);
    fs.writeFileSync(thumbPath, buffer);
    return [{ buffer, mimeType, thumbnailPath: thumbPath }];
  }
  if (asset.kind === 'model3d') {
    const renderDir = path.join(thumbnailRoot, asset.projectId, asset.id);
    fs.mkdirSync(renderDir, { recursive: true });
    const renderResult = await renderTurntable({
      inputPath: asset.absolutePath,
      outputDir: renderDir,
      angles: 4,
      size: 768,
      scriptPath: blenderScriptPath,
      timeoutMs: 180_000,
    });
    const { imagePaths } = renderResult;
    if (imagePaths.length === 0) {
      throw new Error(
        `Blender produced no renders.\nOutput files: ${renderResult.outputDirFiles.join(', ') || 'none'}\nSTDOUT: ${renderResult.stdout.slice(-1000)}\nSTDERR: ${renderResult.stderr.slice(-1000)}`,
      );
    }
    const results = [];
    for (const p of imagePaths) {
      const { buffer, mimeType } = await imageToBuffer(p);
      results.push({ buffer, mimeType, thumbnailPath: p });
    }
    return results;
  }
  throw new Error(`Asset kind "${asset.kind}" is not supported in v1.`);
}

function buildVisionRequest(asset: Asset, images: PreparedImage[]): VisionRequest {
  return {
    images: images.map((i) => ({ data: i.buffer, mimeType: i.mimeType })),
    systemPrompt: CATALOG_SYSTEM_PROMPT,
    userPrompt: buildUserPrompt({
      filename: asset.filename,
      kind: asset.kind === 'image' || asset.kind === 'model3d' ? asset.kind : 'image',
      multiAngle: images.length > 1,
    }),
    jsonSchema: {},
    maxTokens: 1500,
    temperature: 0.3,
  };
}

export async function enrichOne(deps: EnrichmentDeps, assetId: string): Promise<CatalogEntry> {
  const asset = assetQueries.getById(deps.db, assetId);
  if (!asset) throw new Error(`Asset ${assetId} not found`);

  assetQueries.updateStatus(deps.db, asset.id, 'preparing', null);
  deps.onProgress?.({
    projectId: deps.project.id,
    assetId: asset.id,
    status: 'preparing',
    message: 'Generating thumbnails',
    completed: 0,
    total: 1,
  });

  let images: PreparedImage[];
  try {
    images = await prepareImagesForAsset(asset, deps.thumbnailRoot, deps.blenderScriptPath);
  } catch (e) {
    assetQueries.updateStatus(deps.db, asset.id, 'error', (e as Error).message);
    throw e;
  }

  if (images[0]?.thumbnailPath) {
    assetQueries.updateThumbnail(deps.db, asset.id, images[0].thumbnailPath);
  }

  assetQueries.updateStatus(deps.db, asset.id, 'enriching', null);
  deps.onProgress?.({
    projectId: deps.project.id,
    assetId: asset.id,
    status: 'enriching',
    message: `Calling ${deps.provider.id}/${deps.model}`,
    completed: 0,
    total: 1,
  });

  const req = buildVisionRequest(asset, images);

  let response;
  try {
    response = await deps.provider.enrichImage(deps.model, req);
  } catch (e) {
    const firstMessage = (e as Error).message;
    if (asset.kind === 'image') {
      try {
        images = await prepareImagesForAsset(asset, deps.thumbnailRoot, deps.blenderScriptPath, 'jpeg');
        if (images[0]?.thumbnailPath) {
          assetQueries.updateThumbnail(deps.db, asset.id, images[0].thumbnailPath);
        }
        response = await deps.provider.enrichImage(deps.model, buildVisionRequest(asset, images));
      } catch (retryError) {
        const retryMessage = (retryError as Error).message;
        const message = `Image enrichment failed after PNG and JPEG attempts. PNG error: ${firstMessage}. JPEG error: ${retryMessage}`;
        assetQueries.updateStatus(deps.db, asset.id, 'error', message);
        throw new Error(message);
      }
    } else {
      assetQueries.updateStatus(deps.db, asset.id, 'error', firstMessage);
      throw e;
    }
  }

  if (!response) {
    const message = 'Provider returned no response';
    assetQueries.updateStatus(deps.db, asset.id, 'error', message);
    throw new Error(message);
  }

  const entry = jsonToCatalogEntry(
    response.json,
    asset,
    deps.provider.id,
    response.model,
    response.durationMs,
    response.costUsd,
  );

  catalogQueries.upsert(deps.db, entry);
  if (!isShopifyReady(entry)) {
    const message = describeMissingShopifyFields(entry);
    assetQueries.updateStatus(deps.db, asset.id, 'error', message);
    throw new Error(message);
  }
  assetQueries.updateStatus(deps.db, asset.id, 'ready', null);
  deps.onProgress?.({
    projectId: deps.project.id,
    assetId: asset.id,
    status: 'ready',
    message: null,
    completed: 1,
    total: 1,
  });
  return entry;
}

export async function enrichAll(deps: EnrichmentDeps): Promise<void> {
  const assets = assetQueries.listByProject(deps.db, deps.project.id);
  const todo = assets.filter((a) => {
    if (a.kind === 'audio' || a.kind === 'video' || a.kind === 'unknown') return false;
    if (a.status !== 'ready') return true;
    return !isShopifyReady(catalogQueries.getByAssetId(deps.db, a.id));
  });
  const total = todo.length;
  let completed = 0;
  const limit = makeLimit(deps.concurrency ?? 2);

  await Promise.all(
    todo.map((asset) =>
      limit(async () => {
        try {
          await enrichOne(deps, asset.id);
        } catch (e) {
          deps.onProgress?.({
            projectId: deps.project.id,
            assetId: asset.id,
            status: 'error',
            message: (e as Error).message,
            completed,
            total,
          });
        } finally {
          completed += 1;
          deps.onProgress?.({
            projectId: deps.project.id,
            assetId: asset.id,
            status: assetQueries.getById(deps.db, asset.id)?.status ?? 'error',
            message: null,
            completed,
            total,
          });
        }
      }),
    ),
  );
}
