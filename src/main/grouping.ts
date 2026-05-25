/**
 * Grouping engine — turns a flat list of file paths into a structured set of
 * products + variants + assets.
 *
 * This is a pure module. It does NOT touch the database or the filesystem
 * beyond reading small text files (.gltf / .mtl) to resolve declared dependencies.
 *
 * The rules, applied per-directory in this order (each file consumed once):
 *
 *   Rule 1. Dependency parsing
 *           .gltf  -> read JSON for buffers/images -> attach as role=texture
 *           .obj   -> read mtllib refs -> .mtl, parse map_* refs -> attach as texture
 *
 *   Rule 2. PBR material sets
 *           wood_albedo.png + wood_normal.png + wood_roughness.png  ->  one product
 *
 *   Rule 3. Same basename, multi-format = one product, one variant
 *           dragon.glb + dragon.vrm + dragon.fbx  ->  one product, one variant
 *
 *   Rule 4. Same basename, multiple views = one product, one variant, many images
 *           chair_front.png + chair_side.png + chair_back.png  ->  one product
 *
 *   Rule 5. Folder convention (subfolder mode)
 *           A subfolder containing the leftovers of rules 1-4 collapses to one
 *           product if everything in it points to the same logical product.
 *
 *   Rule 6. Standalone leftovers
 *           Any remaining image becomes its own product (role=primary_image).
 *
 *   Rule 7. Variant-suggestion (does NOT auto-merge)
 *           After grouping, products in the same folder sharing a common prefix
 *           and differing by one trailing word are stamped with a shared
 *           variantSuggestionKey so the UI can offer "merge as variants".
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID as uuid } from 'node:crypto';
import {
  Asset,
  AssetRole,
  IMAGE_EXTENSIONS,
  MODEL3D_EXTENSIONS,
  MODEL3D_FORMAT_PREFERENCE,
  PBR_MAP_SUFFIXES,
  Product,
  ProductKind,
  TEXTURE_AUX_EXTENSIONS,
  VIEW_KEYWORDS,
  Variant,
  classifyExtension,
} from '../shared/types';

// ---------------------------------------------------------------------------
// Public surface
// ---------------------------------------------------------------------------

export interface ScannedFile {
  absolutePath: string;
  relativePath: string;
  sizeBytes: number;
  mtime: number;
  hash: string | null;
}

export interface GroupedProduct {
  product: Omit<Product, 'createdAt' | 'updatedAt'>;
  variants: Array<{
    variant: Omit<Variant, 'createdAt' | 'updatedAt'>;
    assets: Array<Omit<Asset, 'createdAt' | 'updatedAt'>>;
  }>;
  // Assets attached at product level (not to any specific variant).
  // Used for product-level docs (README) or cover photos that span all variants.
  productAssets: Array<Omit<Asset, 'createdAt' | 'updatedAt'>>;
}

export interface GroupingOptions {
  projectId: string;
  rootFolder: string;
}

export function groupFilesIntoProducts(
  files: ScannedFile[],
  options: GroupingOptions,
): GroupedProduct[] {
  const byDir = new Map<string, ScannedFile[]>();
  for (const f of files) {
    const dir = path.dirname(f.absolutePath);
    const list = byDir.get(dir) ?? [];
    list.push(f);
    byDir.set(dir, list);
  }

  const allGroups: GroupedProduct[] = [];
  for (const [dir, dirFiles] of byDir) {
    const groupsInDir = groupOneDirectory(dir, dirFiles, options);
    allGroups.push(...groupsInDir);
  }

  applyVariantSuggestionKeys(allGroups);
  return allGroups;
}

// ---------------------------------------------------------------------------
// Per-directory pipeline
// ---------------------------------------------------------------------------

interface WorkingFile extends ScannedFile {
  ext: string;          // lowercased extension (with leading dot)
  basename: string;     // filename without extension
  consumed: boolean;
}

function groupOneDirectory(
  dir: string,
  dirFiles: ScannedFile[],
  options: GroupingOptions,
): GroupedProduct[] {
  const workItems: WorkingFile[] = dirFiles.map((f) => ({
    ...f,
    ext: path.extname(f.absolutePath).toLowerCase(),
    basename: path.basename(f.absolutePath, path.extname(f.absolutePath)),
    consumed: false,
  }));

  const products: GroupedProduct[] = [];

  // RULE 1: Resolve declared dependencies.
  // A .gltf or .obj file may pull other files into its product as role=texture.
  // We do not yet know the parent product id — record (parent file, dependency file) pairs.
  type DepLink = { parent: WorkingFile; dependency: WorkingFile };
  const dependencies: DepLink[] = [];
  for (const item of workItems) {
    if (item.ext === '.gltf') {
      const deps = parseGltfDependencies(item.absolutePath);
      for (const depPath of deps) {
        const dep = workItems.find((w) => samePath(w.absolutePath, depPath));
        if (dep && dep !== item) dependencies.push({ parent: item, dependency: dep });
      }
    } else if (item.ext === '.obj') {
      const deps = parseObjMtlDependencies(item.absolutePath);
      for (const depPath of deps) {
        const dep = workItems.find((w) => samePath(w.absolutePath, depPath));
        if (dep && dep !== item) dependencies.push({ parent: item, dependency: dep });
      }
    }
  }
  const dependencySet = new Set(dependencies.map((d) => d.dependency.absolutePath));

  // RULE 2: PBR material sets.
  // Group files whose basenames match `<material>_<pbr-suffix>` and share `<material>`.
  const pbrGroups = collectPbrMaterialSets(workItems);
  for (const set of pbrGroups) {
    const product = buildPbrProduct(set, dir, options);
    products.push(product);
  }

  // RULE 3: Same basename multi-format 3D.
  // Group remaining 3D files (and any sibling image/document with matching basename) by basename.
  const baseGroups = collectBasenameGroups(workItems, (it) =>
    (MODEL3D_EXTENSIONS as readonly string[]).includes(it.ext) && !it.consumed,
  );
  for (const group of baseGroups) {
    const product = buildModel3dProduct(group, dir, options, dependencies);
    if (product) products.push(product);
  }

  // RULE 4: Same basename multi-view images.
  // Group remaining images by stripped-view basename.
  const viewGroups = collectViewGroups(workItems);
  for (const group of viewGroups) {
    const product = buildImageProductFromViews(group, dir, options);
    if (product) products.push(product);
  }

  // RULE 5: Folder convention — bare-folder collapse.
  // If a directory ended up with exactly one "real" product (model or image-group) plus
  // documents/textures, attach those leftovers to that product as productAssets.
  //
  // For now we apply a softer version: any unconsumed document/text-aux files get
  // attached to the single product if there is exactly one in the dir.
  attachLooseDocsToSingleProduct(products, workItems, options);

  // RULE 6: Standalone image leftovers.
  for (const item of workItems) {
    if (item.consumed) continue;
    if (classifyExtension(item.ext) !== 'image') continue;
    if (dependencySet.has(item.absolutePath)) continue;
    const product = buildStandaloneImageProduct(item, options);
    products.push(product);
    item.consumed = true;
  }

  // RULE 6b: Other unconsumed files (textures referenced but parent missing, orphan docs, etc.)
  // — leave them unconsumed. They'll be persisted by the scanner as product-less assets only
  //   if we ever decide to. For now they're dropped from product output; the scanner will
  //   simply not see them as new products.

  return products;
}

// ---------------------------------------------------------------------------
// Rule helpers
// ---------------------------------------------------------------------------

function parseGltfDependencies(gltfPath: string): string[] {
  try {
    const raw = fs.readFileSync(gltfPath, 'utf8');
    const json = JSON.parse(raw) as {
      buffers?: Array<{ uri?: string }>;
      images?: Array<{ uri?: string }>;
    };
    const dir = path.dirname(gltfPath);
    const out: string[] = [];
    for (const buf of json.buffers ?? []) {
      if (buf.uri && !isDataUri(buf.uri)) {
        out.push(path.resolve(dir, decodeURI(buf.uri)));
      }
    }
    for (const img of json.images ?? []) {
      if (img.uri && !isDataUri(img.uri)) {
        out.push(path.resolve(dir, decodeURI(img.uri)));
      }
    }
    return out;
  } catch {
    return [];
  }
}

function parseObjMtlDependencies(objPath: string): string[] {
  try {
    const raw = fs.readFileSync(objPath, 'utf8');
    const dir = path.dirname(objPath);
    const out: string[] = [];
    const mtllibs: string[] = [];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.toLowerCase().startsWith('mtllib ')) {
        const rest = trimmed.slice(7).trim();
        for (const part of rest.split(/\s+/)) {
          mtllibs.push(path.resolve(dir, part));
        }
      }
    }
    for (const mtlPath of mtllibs) {
      out.push(mtlPath);
      try {
        const mtlRaw = fs.readFileSync(mtlPath, 'utf8');
        const mtlDir = path.dirname(mtlPath);
        for (const line of mtlRaw.split(/\r?\n/)) {
          const t = line.trim();
          const m = t.match(/^map_\S+\s+(.+)$/i);
          if (m) {
            const tex = m[1].trim();
            if (tex && !tex.startsWith('-')) {
              out.push(path.resolve(mtlDir, tex));
            }
          }
        }
      } catch {
        // mtl missing or unreadable — record only the mtllib reference
      }
    }
    return out;
  } catch {
    return [];
  }
}

function isDataUri(s: string): boolean {
  return s.startsWith('data:');
}

// ----- Rule 2: PBR sets -----

interface PbrSet {
  material: string;      // e.g. "wood"
  maps: WorkingFile[];   // all files in this set
}

function collectPbrMaterialSets(workItems: WorkingFile[]): PbrSet[] {
  const byMaterial = new Map<string, WorkingFile[]>();
  for (const item of workItems) {
    if (item.consumed) continue;
    if (classifyExtension(item.ext) !== 'image') continue;
    const split = splitPbrName(item.basename);
    if (!split) continue;
    const key = split.material.toLowerCase();
    const list = byMaterial.get(key) ?? [];
    list.push(item);
    byMaterial.set(key, list);
  }
  const sets: PbrSet[] = [];
  for (const [material, maps] of byMaterial) {
    // Require at least 2 maps to call something a PBR set (a lone "wood_albedo.png"
    // is ambiguous — could just be a tagged filename).
    if (maps.length >= 2) {
      sets.push({ material, maps });
      for (const m of maps) m.consumed = true;
    }
  }
  return sets;
}

function splitPbrName(basename: string): { material: string; suffix: string } | null {
  const lower = basename.toLowerCase();
  // Try longest suffix first to catch "base_color" before "color"
  const sorted = [...PBR_MAP_SUFFIXES].sort((a, b) => b.length - a.length);
  for (const suffix of sorted) {
    const candidates = [
      `_${suffix}`,
      `-${suffix}`,
      `.${suffix}`,
    ];
    for (const sep of candidates) {
      if (lower.endsWith(sep)) {
        const material = basename.slice(0, basename.length - sep.length);
        if (material.length > 0) return { material, suffix };
      }
    }
  }
  return null;
}

function buildPbrProduct(
  set: PbrSet,
  dir: string,
  options: GroupingOptions,
): GroupedProduct {
  const productId = uuid();
  const variantId = uuid();
  const name = humanize(set.material);
  const handle = slugify(set.material);

  // Pick the album/diffuse map as the "primary" if present, else first.
  const primary =
    set.maps.find((m) => {
      const s = splitPbrName(m.basename);
      return s && /(albedo|basecolor|base_color|diffuse|color)/.test(s.suffix);
    }) ?? set.maps[0];

  const assets = set.maps.map((m): Omit<Asset, 'createdAt' | 'updatedAt'> => ({
    id: uuid(),
    projectId: options.projectId,
    productId,
    variantId,
    role: 'pbr_map',
    absolutePath: m.absolutePath,
    relativePath: m.relativePath,
    filename: path.basename(m.absolutePath),
    extension: m.ext,
    kind: 'image',
    sizeBytes: m.sizeBytes,
    mtime: m.mtime,
    hash: m.hash,
    thumbnailPath: null,
    status: 'discovered',
    errorMessage: null,
  }));
  const primaryAsset = assets.find((a) => samePath(a.absolutePath, primary.absolutePath))!;

  const product: Omit<Product, 'createdAt' | 'updatedAt'> = {
    id: productId,
    projectId: options.projectId,
    name,
    handle,
    rootPath: dir,
    kind: 'pbr_material',
    optionNames: [],
    variantSuggestionKey: null,
    status: 'discovered',
    errorMessage: null,
  };

  const variant: Omit<Variant, 'createdAt' | 'updatedAt'> = {
    id: variantId,
    productId,
    position: 0,
    optionValues: [],
    primaryAssetId: primaryAsset.id,
    previewAssetId: null,
    sku: null,
    price: null,
  };

  return {
    product,
    variants: [{ variant, assets }],
    productAssets: [],
  };
}

// ----- Rule 3: Basename groups (3D + optional sibling images/docs) -----

interface BasenameGroup {
  basename: string;
  files: WorkingFile[];
}

function collectBasenameGroups(
  workItems: WorkingFile[],
  seedPredicate: (it: WorkingFile) => boolean,
): BasenameGroup[] {
  // Find seeds (3D files), bucket by basename, then pull in sibling files with the same basename.
  const byBasename = new Map<string, WorkingFile[]>();
  for (const item of workItems) {
    if (!seedPredicate(item)) continue;
    const key = item.basename.toLowerCase();
    const list = byBasename.get(key) ?? [];
    list.push(item);
    byBasename.set(key, list);
  }
  const groups: BasenameGroup[] = [];
  for (const [key, seeds] of byBasename) {
    const all: WorkingFile[] = [...seeds];
    // Pull in any sibling with exactly the same basename (different ext) that isn't yet consumed
    // and isn't another 3D file we'd re-process here.
    for (const item of workItems) {
      if (item.consumed) continue;
      if (seeds.includes(item)) continue;
      if (item.basename.toLowerCase() !== key) continue;
      all.push(item);
    }
    groups.push({ basename: seeds[0].basename, files: all });
  }
  return groups;
}

function buildModel3dProduct(
  group: BasenameGroup,
  dir: string,
  options: GroupingOptions,
  dependencyLinks: Array<{ parent: WorkingFile; dependency: WorkingFile }>,
): GroupedProduct | null {
  const productId = uuid();
  const variantId = uuid();
  const name = humanize(group.basename);
  const handle = slugify(group.basename);

  // Choose primary 3D file by format preference.
  const models = group.files.filter((f) =>
    (MODEL3D_EXTENSIONS as readonly string[]).includes(f.ext),
  );
  models.sort(
    (a, b) =>
      formatRank(a.ext) - formatRank(b.ext) || a.basename.localeCompare(b.basename),
  );
  const primaryModel = models[0];

  // Assets for this variant: every grouped file gets a role.
  const variantAssets: Array<Omit<Asset, 'createdAt' | 'updatedAt'>> = [];
  const productLevelAssets: Array<Omit<Asset, 'createdAt' | 'updatedAt'>> = [];

  for (const f of group.files) {
    const role = roleForGroupedFile(f, primaryModel, dependencyLinks);
    const a: Omit<Asset, 'createdAt' | 'updatedAt'> = {
      id: uuid(),
      projectId: options.projectId,
      productId,
      variantId: role === 'document' ? null : variantId,
      role,
      absolutePath: f.absolutePath,
      relativePath: f.relativePath,
      filename: path.basename(f.absolutePath),
      extension: f.ext,
      kind: classifyExtension(f.ext),
      sizeBytes: f.sizeBytes,
      mtime: f.mtime,
      hash: f.hash,
      thumbnailPath: null,
      status: 'discovered',
      errorMessage: null,
    };
    if (role === 'document') productLevelAssets.push(a);
    else variantAssets.push(a);
    f.consumed = true;
  }

  // Pull in any dependency files (textures, .bin, .mtl) declared by the primary model
  // or by an alternate 3D model in this group. They get role=texture and are attached to the variant.
  const myFiles = new Set(group.files.map((f) => f.absolutePath));
  for (const link of dependencyLinks) {
    if (!myFiles.has(link.parent.absolutePath)) continue;
    if (link.dependency.consumed) continue;
    const dep = link.dependency;
    const a: Omit<Asset, 'createdAt' | 'updatedAt'> = {
      id: uuid(),
      projectId: options.projectId,
      productId,
      variantId,
      role: 'texture',
      absolutePath: dep.absolutePath,
      relativePath: dep.relativePath,
      filename: path.basename(dep.absolutePath),
      extension: dep.ext,
      kind: classifyExtension(dep.ext) === 'unknown' ? 'image' : classifyExtension(dep.ext),
      sizeBytes: dep.sizeBytes,
      mtime: dep.mtime,
      hash: dep.hash,
      thumbnailPath: null,
      status: 'discovered',
      errorMessage: null,
    };
    variantAssets.push(a);
    dep.consumed = true;
  }

  const primaryAssetId =
    variantAssets.find(
      (a) => samePath(a.absolutePath, primaryModel.absolutePath),
    )?.id ?? variantAssets[0].id;
  const previewAsset = variantAssets.find((a) => a.role === 'preview_image');

  const product: Omit<Product, 'createdAt' | 'updatedAt'> = {
    id: productId,
    projectId: options.projectId,
    name,
    handle,
    rootPath: dir,
    kind: 'model3d',
    optionNames: [],
    variantSuggestionKey: null,
    status: 'discovered',
    errorMessage: null,
  };

  const variant: Omit<Variant, 'createdAt' | 'updatedAt'> = {
    id: variantId,
    productId,
    position: 0,
    optionValues: [],
    primaryAssetId,
    previewAssetId: previewAsset?.id ?? null,
    sku: null,
    price: null,
  };

  return {
    product,
    variants: [{ variant, assets: variantAssets }],
    productAssets: productLevelAssets,
  };
}

function roleForGroupedFile(
  f: WorkingFile,
  primaryModel: WorkingFile,
  _depLinks: Array<{ parent: WorkingFile; dependency: WorkingFile }>,
): AssetRole {
  if (samePath(f.absolutePath, primaryModel.absolutePath)) return 'primary_3d';
  if ((MODEL3D_EXTENSIONS as readonly string[]).includes(f.ext)) return 'alternate_3d';
  if (classifyExtension(f.ext) === 'image') return 'preview_image';
  if ((TEXTURE_AUX_EXTENSIONS as readonly string[]).includes(f.ext)) return 'texture';
  if (classifyExtension(f.ext) === 'document') return 'document';
  return 'document';
}

function formatRank(ext: string): number {
  const idx = MODEL3D_FORMAT_PREFERENCE.indexOf(ext);
  return idx === -1 ? 99 : idx;
}

// ----- Rule 4: View groups -----

interface ViewGroup {
  stem: string;            // basename with view suffix stripped
  files: WorkingFile[];
}

function collectViewGroups(workItems: WorkingFile[]): ViewGroup[] {
  // Bucket remaining images by their "stem" (basename minus view suffix).
  const byStem = new Map<string, WorkingFile[]>();
  for (const item of workItems) {
    if (item.consumed) continue;
    if (classifyExtension(item.ext) !== 'image') continue;
    const stem = stripViewSuffix(item.basename);
    if (!stem) continue;
    const key = stem.toLowerCase();
    const list = byStem.get(key) ?? [];
    list.push(item);
    byStem.set(key, list);
  }
  const groups: ViewGroup[] = [];
  for (const [, files] of byStem) {
    if (files.length < 2) continue; // need at least 2 views to call it a view group
    groups.push({ stem: stripViewSuffix(files[0].basename) ?? files[0].basename, files });
  }
  return groups;
}

function stripViewSuffix(basename: string): string | null {
  const lower = basename.toLowerCase();
  // Pattern 1: ends with _<keyword>
  for (const kw of VIEW_KEYWORDS) {
    for (const sep of ['_', '-']) {
      const tail = sep + kw;
      if (lower.endsWith(tail)) {
        return basename.slice(0, basename.length - tail.length);
      }
    }
  }
  // Pattern 2: ends with _01 / _02 / -1 / -2 ... (1-3 digits)
  const m = basename.match(/^(.*?)[-_](\d{1,3})$/);
  if (m && m[1].length > 0) return m[1];
  return null;
}

function buildImageProductFromViews(
  group: ViewGroup,
  dir: string,
  options: GroupingOptions,
): GroupedProduct | null {
  if (group.files.length === 0) return null;
  const productId = uuid();
  const variantId = uuid();
  const name = humanize(group.stem);
  const handle = slugify(group.stem);

  // Pick the "hero" view as primary if present; else first by name.
  const sorted = [...group.files].sort((a, b) => viewRank(a.basename) - viewRank(b.basename));
  const primaryFile = sorted[0];

  const assets = sorted.map((f, idx): Omit<Asset, 'createdAt' | 'updatedAt'> => ({
    id: uuid(),
    projectId: options.projectId,
    productId,
    variantId,
    role: idx === 0 ? 'preview_image' : 'additional_view',
    absolutePath: f.absolutePath,
    relativePath: f.relativePath,
    filename: path.basename(f.absolutePath),
    extension: f.ext,
    kind: 'image',
    sizeBytes: f.sizeBytes,
    mtime: f.mtime,
    hash: f.hash,
    thumbnailPath: null,
    status: 'discovered',
    errorMessage: null,
  }));
  for (const f of group.files) f.consumed = true;
  const primaryAsset = assets.find((a) => samePath(a.absolutePath, primaryFile.absolutePath))!;

  const product: Omit<Product, 'createdAt' | 'updatedAt'> = {
    id: productId,
    projectId: options.projectId,
    name,
    handle,
    rootPath: dir,
    kind: 'image',
    optionNames: [],
    variantSuggestionKey: null,
    status: 'discovered',
    errorMessage: null,
  };

  const variant: Omit<Variant, 'createdAt' | 'updatedAt'> = {
    id: variantId,
    productId,
    position: 0,
    optionValues: [],
    primaryAssetId: primaryAsset.id,
    previewAssetId: primaryAsset.id,
    sku: null,
    price: null,
  };

  return { product, variants: [{ variant, assets }], productAssets: [] };
}

function viewRank(basename: string): number {
  const lower = basename.toLowerCase();
  if (/hero/.test(lower)) return 0;
  if (/(_|-)front$/.test(lower)) return 1;
  if (/(_|-)3quarter$|(_|-)threequarter$/.test(lower)) return 2;
  if (/(_|-)side$|(_|-)left$|(_|-)right$/.test(lower)) return 3;
  if (/(_|-)back$/.test(lower)) return 4;
  if (/(_|-)top$|(_|-)bottom$/.test(lower)) return 5;
  if (/(_|-)detail$|(_|-)closeup$/.test(lower)) return 6;
  return 10;
}

// ----- Rule 5: attach loose docs to single product in dir -----

function attachLooseDocsToSingleProduct(
  productsInDir: GroupedProduct[],
  workItems: WorkingFile[],
  options: GroupingOptions,
): void {
  if (productsInDir.length !== 1) return;
  const product = productsInDir[0];
  for (const item of workItems) {
    if (item.consumed) continue;
    if (classifyExtension(item.ext) !== 'document') continue;
    product.productAssets.push({
      id: uuid(),
      projectId: options.projectId,
      productId: product.product.id,
      variantId: null,
      role: 'document',
      absolutePath: item.absolutePath,
      relativePath: item.relativePath,
      filename: path.basename(item.absolutePath),
      extension: item.ext,
      kind: 'document',
      sizeBytes: item.sizeBytes,
      mtime: item.mtime,
      hash: item.hash,
      thumbnailPath: null,
      status: 'discovered',
      errorMessage: null,
    });
    item.consumed = true;
  }
}

// ----- Rule 6: standalone image -----

function buildStandaloneImageProduct(
  item: WorkingFile,
  options: GroupingOptions,
): GroupedProduct {
  const productId = uuid();
  const variantId = uuid();
  const name = humanize(item.basename);
  const handle = slugify(item.basename);
  const asset: Omit<Asset, 'createdAt' | 'updatedAt'> = {
    id: uuid(),
    projectId: options.projectId,
    productId,
    variantId,
    role: 'primary_image',
    absolutePath: item.absolutePath,
    relativePath: item.relativePath,
    filename: path.basename(item.absolutePath),
    extension: item.ext,
    kind: 'image',
    sizeBytes: item.sizeBytes,
    mtime: item.mtime,
    hash: item.hash,
    thumbnailPath: null,
    status: 'discovered',
    errorMessage: null,
  };
  return {
    product: {
      id: productId,
      projectId: options.projectId,
      name,
      handle,
      rootPath: path.dirname(item.absolutePath),
      kind: 'image',
      optionNames: [],
      variantSuggestionKey: null,
      status: 'discovered',
      errorMessage: null,
    },
    variants: [
      {
        variant: {
          id: variantId,
          productId,
          position: 0,
          optionValues: [],
          primaryAssetId: asset.id,
          previewAssetId: asset.id,
          sku: null,
          price: null,
        },
        assets: [asset],
      },
    ],
    productAssets: [],
  };
}

// ---------------------------------------------------------------------------
// Rule 7: Variant suggestion (post-pass)
// ---------------------------------------------------------------------------
//
// Look for products in the same folder whose names share a common prefix and
// differ by one trailing token. e.g. "dragon brass", "dragon iron", "dragon stone".
// Stamp all such products with a shared `variantSuggestionKey` so the UI can
// surface a "merge as variants" prompt.

function applyVariantSuggestionKeys(groups: GroupedProduct[]): void {
  const byDir = new Map<string, GroupedProduct[]>();
  for (const g of groups) {
    const dir = g.product.rootPath;
    const list = byDir.get(dir) ?? [];
    list.push(g);
    byDir.set(dir, list);
  }
  for (const [, list] of byDir) {
    if (list.length < 2) continue;
    const buckets = new Map<string, GroupedProduct[]>();
    for (const g of list) {
      const tokens = g.product.name.toLowerCase().split(/\s+/);
      if (tokens.length < 2) continue;
      const prefix = tokens.slice(0, -1).join(' ');
      if (!prefix) continue;
      const bucket = buckets.get(prefix) ?? [];
      bucket.push(g);
      buckets.set(prefix, bucket);
    }
    for (const [prefix, bucket] of buckets) {
      if (bucket.length < 2) continue;
      const key = `suggest:${prefix}`;
      for (const g of bucket) {
        g.product.variantSuggestionKey = key;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function samePath(a: string, b: string): boolean {
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

export function humanize(basename: string): string {
  return basename
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((w) => (w.length === 0 ? w : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
}

// Make sure IMAGE_EXTENSIONS is "used" so unused-import lint stays quiet. The list
// is referenced via classifyExtension() in callers; this re-export keeps it handy.
export const SUPPORTED_IMAGE_EXTENSIONS = IMAGE_EXTENSIONS;
