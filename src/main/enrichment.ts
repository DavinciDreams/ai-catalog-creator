import fs from 'node:fs';
import path from 'node:path';
import { randomUUID as uuid } from 'node:crypto';
import type Database from 'better-sqlite3';

import type {
  Asset,
  AssetRole,
  CatalogEntry,
  EnrichmentProgress,
  Product,
  Project,
  ProviderId,
  Variant,
  VariantCatalogEntry,
} from '../shared/types';
import { classifyExtension } from '../shared/types';
import {
  assetQueries,
  catalogQueries,
  productQueries,
  variantCatalogQueries,
  variantQueries,
} from './db';
import { imageToBuffer, imageToJpegBuffer } from './thumbnails';
import { renderTurntable } from './workers/blenderRender';
import { CATALOG_SYSTEM_PROMPT, buildUserPrompt } from './prompts';
import type { VisionProvider, VisionRequest } from './providers/types';
import { describeMissingShopifyFields, isShopifyReady } from './catalogQuality';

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

type PreparedImage = { buffer: Buffer; mimeType: string; thumbnailPath: string };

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
  product: Product,
  providerId: ProviderId,
  model: string,
  durationMs: number,
  costUsd: number | null,
): CatalogEntry {
  const r = (json ?? {}) as RawCatalogJson;
  const fallbackTitle = product.name;
  const title = asString(r.title, fallbackTitle).trim() || fallbackTitle;
  const handle = asString(r.handle).trim() || slugify(title) || product.handle;
  return {
    productId: product.id,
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

function jsonToVariantEntry(
  json: unknown,
  variant: Variant,
  providerId: ProviderId,
  model: string,
  durationMs: number,
  costUsd: number | null,
): VariantCatalogEntry {
  const r = (json ?? {}) as RawCatalogJson;
  return {
    variantId: variant.id,
    productId: variant.productId,
    shortDescription: asString(r.short_description),
    longDescription: asString(r.long_description),
    tags: asStringArray(r.tags),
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

function persistGeneratedAsset(
  db: Database.Database,
  variant: Variant,
  projectId: string,
  filePath: string,
  role: AssetRole,
): Asset {
  const now = Date.now();
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch {
    stat = { size: 0, mtimeMs: now } as fs.Stats;
  }
  const ext = path.extname(filePath).toLowerCase();
  const asset: Asset = {
    id: uuid(),
    projectId,
    productId: variant.productId,
    variantId: variant.id,
    role,
    absolutePath: filePath,
    relativePath: path.basename(filePath),
    filename: path.basename(filePath),
    extension: ext,
    kind: classifyExtension(ext),
    sizeBytes: stat.size,
    mtime: stat.mtimeMs,
    hash: null,
    thumbnailPath: role === 'turntable_render' ? filePath : null,
    status: 'ready',
    errorMessage: null,
    createdAt: now,
    updatedAt: now,
  };
  assetQueries.upsert(db, asset);
  return asset;
}

// Build the list of images to send to the AI for a given variant.
// Order: user-provided preview/additional views first (highest signal), then any
// turntable renders already on disk, then a fresh render pass if needed.
async function prepareImagesForVariant(
  db: Database.Database,
  variant: Variant,
  variantAssets: Asset[],
  thumbnailRoot: string,
  blenderScriptPath: string,
  format: 'png' | 'jpeg' = 'png',
): Promise<{ images: PreparedImage[]; updatedAssets: Asset[] }> {
  const out: PreparedImage[] = [];
  const updatedAssets: Asset[] = [...variantAssets];

  // 1. User-shot photos (preview_image, additional_view) and standalone primary_image
  const userImages = variantAssets
    .filter(
      (a) =>
        a.kind === 'image' &&
        (a.role === 'preview_image' ||
          a.role === 'additional_view' ||
          a.role === 'primary_image' ||
          a.role === 'pbr_map'),
    )
    .sort(rolePriority);

  for (const a of userImages) {
    try {
      const { buffer, mimeType } =
        format === 'png'
          ? await imageToBuffer(a.absolutePath)
          : await imageToJpegBuffer(a.absolutePath);
      out.push({ buffer, mimeType, thumbnailPath: a.absolutePath });
    } catch {
      // skip unreadable image
    }
  }

  // 2. Already-rendered turntable frames (from a prior enrichment run)
  for (const a of variantAssets.filter((x) => x.role === 'turntable_render')) {
    try {
      const { buffer, mimeType } = await imageToBuffer(a.absolutePath);
      out.push({ buffer, mimeType, thumbnailPath: a.absolutePath });
    } catch {
      // skip
    }
  }

  // 3. For 3D variants, render fresh frames + a turntable video. Even if user images
  //    exist, the renders fill in angles the user didn't shoot — they become additional
  //    Shopify product images. The MP4 becomes the product video.
  //    Skipped entirely when blenderScriptPath is empty (images-only catalogs).
  const has3d = variantAssets.some(
    (a) => a.role === 'primary_3d' || a.role === 'alternate_3d',
  );
  const hasRenders = variantAssets.some((a) => a.role === 'turntable_render');
  if (has3d && !hasRenders && blenderScriptPath) {
    const primary3d =
      variantAssets.find((a) => a.role === 'primary_3d') ??
      variantAssets.find((a) => a.role === 'alternate_3d');
    if (primary3d) {
      const renderDir = path.join(thumbnailRoot, primary3d.projectId, variant.id);
      fs.mkdirSync(renderDir, { recursive: true });
      const renderResult = await renderTurntable({
        inputPath: primary3d.absolutePath,
        outputDir: renderDir,
        angles: 4,
        size: 768,
        scriptPath: blenderScriptPath,
        video: true,
        videoFrames: 60,
        videoFps: 30,
        timeoutMs: 360_000,
      });
      if (renderResult.imagePaths.length === 0 && out.length === 0) {
        throw new Error(
          `Blender produced no renders and no user images exist.\nFiles in output dir: ${renderResult.outputDirFiles.join(', ') || 'none'}\nSTDOUT: ${renderResult.stdout.slice(-500)}\nSTDERR: ${renderResult.stderr.slice(-500)}`,
        );
      }
      for (const p of renderResult.imagePaths) {
        const persisted = persistGeneratedAsset(
          db,
          variant,
          primary3d.projectId,
          p,
          'turntable_render',
        );
        updatedAssets.push(persisted);
        try {
          const { buffer, mimeType } = await imageToBuffer(p);
          out.push({ buffer, mimeType, thumbnailPath: p });
        } catch {
          // skip unreadable render
        }
      }
      if (renderResult.videoPath) {
        const videoAsset = persistGeneratedAsset(
          db,
          variant,
          primary3d.projectId,
          renderResult.videoPath,
          'turntable_video',
        );
        updatedAssets.push(videoAsset);
      }
    }
  }

  if (out.length === 0) {
    throw new Error('No usable images found for this variant.');
  }
  return { images: out, updatedAssets };
}

function rolePriority(a: Asset, b: Asset): number {
  const order: Record<string, number> = {
    primary_image: 0,
    preview_image: 1,
    additional_view: 2,
    pbr_map: 3,
    turntable_render: 4,
  };
  const ra = order[a.role] ?? 99;
  const rb = order[b.role] ?? 99;
  if (ra !== rb) return ra - rb;
  return a.filename.localeCompare(b.filename);
}

function buildVisionRequest(
  product: Product,
  variant: Variant,
  variantAssets: Asset[],
  images: PreparedImage[],
): VisionRequest {
  const has3d = variantAssets.some((a) => a.role === 'primary_3d' || a.role === 'alternate_3d');
  const kindHint: 'image' | 'model3d' = has3d ? 'model3d' : 'image';
  return {
    images: images.map((i) => ({ data: i.buffer, mimeType: i.mimeType })),
    systemPrompt: CATALOG_SYSTEM_PROMPT,
    userPrompt: buildUserPrompt({
      filename: product.name + (variant.optionValues.length > 0 ? ` (${variant.optionValues.join(' / ')})` : ''),
      kind: kindHint,
      multiAngle: images.length > 1,
    }),
    jsonSchema: {},
    maxTokens: 1500,
    temperature: 0.3,
  };
}

export async function enrichOneProduct(
  deps: EnrichmentDeps,
  productId: string,
): Promise<CatalogEntry> {
  const product = productQueries.getById(deps.db, productId);
  if (!product) throw new Error(`Product ${productId} not found`);

  const variants = variantQueries.listByProduct(deps.db, product.id);
  if (variants.length === 0) throw new Error(`Product ${product.id} has no variants`);

  productQueries.updateStatus(deps.db, product.id, 'preparing', null);
  deps.onProgress?.({
    projectId: deps.project.id,
    productId: product.id,
    status: 'preparing',
    message: 'Generating images',
    completed: 0,
    total: 1,
  });

  // Always describe each variant individually (a red shirt is not a blue shirt).
  // The first variant's response becomes the product-level CatalogEntry; subsequent
  // variants get their own per-variant entries.
  let firstEntry: CatalogEntry | null = null;
  let firstThumb: string | null = null;

  for (let i = 0; i < variants.length; i++) {
    const v = variants[i];
    const variantAssets = assetQueries.listByVariant(deps.db, v.id);

    let images: PreparedImage[];
    let assetsForCall = variantAssets;
    try {
      const prep = await prepareImagesForVariant(
        deps.db,
        v,
        variantAssets,
        deps.thumbnailRoot,
        deps.blenderScriptPath,
      );
      images = prep.images;
      assetsForCall = prep.updatedAssets;
    } catch (e) {
      productQueries.updateStatus(deps.db, product.id, 'error', (e as Error).message);
      throw e;
    }

    if (i === 0 && images[0]?.thumbnailPath) {
      firstThumb = images[0].thumbnailPath;
    }

    productQueries.updateStatus(deps.db, product.id, 'enriching', null);
    deps.onProgress?.({
      projectId: deps.project.id,
      productId: product.id,
      status: 'enriching',
      message: `Variant ${i + 1}/${variants.length} — ${deps.provider.id}/${deps.model}`,
      completed: i,
      total: variants.length,
    });

    const req = buildVisionRequest(product, v, assetsForCall, images);
    let response;
    try {
      response = await deps.provider.enrichImage(deps.model, req);
    } catch (e) {
      const firstMessage = (e as Error).message;
      // JPEG retry for image-only variants
      const isImageOnly = assetsForCall.every((a) => a.kind === 'image');
      if (isImageOnly) {
        try {
          const retry = await prepareImagesForVariant(
            deps.db,
            v,
            variantAssets,
            deps.thumbnailRoot,
            deps.blenderScriptPath,
            'jpeg',
          );
          images = retry.images;
          assetsForCall = retry.updatedAssets;
          response = await deps.provider.enrichImage(
            deps.model,
            buildVisionRequest(product, v, assetsForCall, images),
          );
        } catch (retryError) {
          const retryMessage = (retryError as Error).message;
          const message = `Variant enrichment failed (PNG: ${firstMessage}; JPEG: ${retryMessage})`;
          productQueries.updateStatus(deps.db, product.id, 'error', message);
          throw new Error(message);
        }
      } else {
        productQueries.updateStatus(deps.db, product.id, 'error', firstMessage);
        throw e;
      }
    }

    if (!response) {
      const message = 'Provider returned no response';
      productQueries.updateStatus(deps.db, product.id, 'error', message);
      throw new Error(message);
    }

    if (i === 0) {
      firstEntry = jsonToCatalogEntry(
        response.json,
        product,
        deps.provider.id,
        response.model,
        response.durationMs,
        response.costUsd,
      );
      catalogQueries.upsert(deps.db, firstEntry);
    }
    if (variants.length > 1) {
      const variantEntry = jsonToVariantEntry(
        response.json,
        v,
        deps.provider.id,
        response.model,
        response.durationMs,
        response.costUsd,
      );
      variantCatalogQueries.upsert(deps.db, variantEntry);
    }
  }

  if (!firstEntry) {
    throw new Error('Enrichment produced no catalog entry');
  }

  // Stamp the chosen thumbnail on the primary asset of the first variant for the UI.
  if (firstThumb) {
    const v0 = variants[0];
    assetQueries.updateThumbnail(deps.db, v0.primaryAssetId, firstThumb);
  }

  if (!isShopifyReady(firstEntry)) {
    const message = describeMissingShopifyFields(firstEntry);
    productQueries.updateStatus(deps.db, product.id, 'error', message);
    throw new Error(message);
  }
  productQueries.updateStatus(deps.db, product.id, 'ready', null);
  deps.onProgress?.({
    projectId: deps.project.id,
    productId: product.id,
    status: 'ready',
    message: null,
    completed: variants.length,
    total: variants.length,
  });
  return firstEntry;
}

export async function enrichAll(deps: EnrichmentDeps): Promise<void> {
  const products = productQueries.listByProject(deps.db, deps.project.id);
  const todo = products.filter((p) => {
    if (p.status !== 'ready') return true;
    return !isShopifyReady(catalogQueries.getByProductId(deps.db, p.id));
  });
  const total = todo.length;
  let completed = 0;
  const limit = makeLimit(deps.concurrency ?? 2);

  await Promise.all(
    todo.map((product) =>
      limit(async () => {
        try {
          await enrichOneProduct(deps, product.id);
        } catch (e) {
          deps.onProgress?.({
            projectId: deps.project.id,
            productId: product.id,
            status: 'error',
            message: (e as Error).message,
            completed,
            total,
          });
        } finally {
          completed += 1;
          deps.onProgress?.({
            projectId: deps.project.id,
            productId: product.id,
            status: productQueries.getById(deps.db, product.id)?.status ?? 'error',
            message: null,
            completed,
            total,
          });
        }
      }),
    ),
  );
}
