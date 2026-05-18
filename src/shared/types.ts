export type AssetKind = 'image' | 'model3d' | 'audio' | 'video' | 'document' | 'unknown';

export type AssetStatus =
  | 'discovered'
  | 'preparing'
  | 'enriching'
  | 'ready'
  | 'error';

export type ProductKind = 'image' | 'model3d' | 'pbr_material' | 'mixed';

export type AssetRole =
  | 'primary_image'        // standalone image product
  | 'preview_image'        // user-provided photo of a product (often beside a 3D file)
  | 'additional_view'      // another angle of the same product (front/side/back/etc.)
  | 'primary_3d'           // canonical 3D file for the variant
  | 'alternate_3d'         // same product, different 3D format (.vrm next to .glb)
  | 'pbr_map'              // a single PBR map (_albedo, _normal, etc.) inside a material set
  | 'texture'              // referenced texture for a model (.bin, .mtl, mapped png) — never enriched
  | 'turntable_render'     // generated frame from Blender
  | 'turntable_video'      // generated MP4 from Blender
  | 'document';            // README / license / docs — kept but not enriched

export interface Asset {
  id: string;
  projectId: string;
  productId: string;
  variantId: string | null;
  role: AssetRole;
  absolutePath: string;
  relativePath: string;
  filename: string;
  extension: string;
  kind: AssetKind;
  sizeBytes: number;
  mtime: number;
  hash: string | null;
  thumbnailPath: string | null;
  // Per-asset status only used for the "primary" asset of a variant when convenient;
  // product-level status is the source of truth.
  status: AssetStatus;
  errorMessage: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface Variant {
  id: string;
  productId: string;
  position: number;
  optionValues: string[];        // parallel to product.optionNames; empty if product has no options
  primaryAssetId: string;        // the canonical file for this variant
  previewAssetId: string | null; // user photo override, if any
  sku: string | null;
  price: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface Product {
  id: string;
  projectId: string;
  name: string;                  // derived (folder name or shared basename)
  handle: string;                // url-safe slug; auto-derived, user-editable
  rootPath: string;              // folder this product lives in
  kind: ProductKind;
  optionNames: string[];         // e.g. ["Material"]; empty if no variants
  // Variant suggestion from grouping engine: a hint for the UI, not auto-applied.
  // Format: { groupKey, suggestedOptionName }. UI can offer "merge with N other products".
  variantSuggestionKey: string | null;
  status: AssetStatus;
  errorMessage: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface CatalogEntry {
  productId: string;
  title: string;
  handle: string;
  shortDescription: string;
  longDescription: string;
  category: string;
  subcategory: string | null;
  tags: string[];
  attributes: Record<string, string | number | boolean | null>;
  suggestedPrice: number | null;
  vendor: string | null;
  productType: string | null;
  llmProvider: string;
  llmModel: string;
  llmCostUsd: number | null;
  llmDurationMs: number | null;
  generatedAt: number;
  editedByUser: boolean;
}

// Optional per-variant copy — generated when a product has variants, since each variant
// is described separately (a red shirt is not a blue shirt). When no variants exist,
// only the product-level CatalogEntry is used.
export interface VariantCatalogEntry {
  variantId: string;
  productId: string;
  shortDescription: string;
  longDescription: string;
  tags: string[];
  llmProvider: string;
  llmModel: string;
  llmCostUsd: number | null;
  llmDurationMs: number | null;
  generatedAt: number;
  editedByUser: boolean;
}

export type ProviderId =
  | 'ollama'
  | 'openai'
  | 'anthropic'
  | 'openrouter'
  | 'nemotron'
  | 'nvidia';

export interface ProviderConfig {
  id: ProviderId;
  enabled: boolean;
  apiKeyRef: string | null;
  baseUrl: string | null;
  defaultModel: string;
}

export interface Project {
  id: string;
  name: string;
  assetsFolder: string;
  thumbnailFolder: string;
  dbPath: string;
  activeProvider: ProviderId;
  activeModel: string;
  // When true, the scanner skips 3D model files entirely and enrichment never
  // invokes Blender. Set per-catalog at creation; user can flip it later.
  imagesOnly: boolean;
  createdAt: number;
  lastOpenedAt: number;
}

export interface ScanProgress {
  projectId: string;
  scanned: number;
  total: number;
  currentFile: string | null;
}

export interface EnrichmentProgress {
  projectId: string;
  productId: string;
  status: AssetStatus;
  message: string | null;
  completed: number;
  total: number;
}

export const IMAGE_EXTENSIONS = [
  '.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.tiff', '.tif',
] as const;

export const MODEL3D_EXTENSIONS = [
  '.glb', '.gltf', '.vrm', '.obj', '.fbx', '.stl', '.ply', '.dae', '.3ds',
] as const;

export const AUDIO_EXTENSIONS = [
  '.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac',
] as const;

export const VIDEO_EXTENSIONS = [
  '.mp4', '.mov', '.webm', '.mkv', '.avi',
] as const;

export const DOCUMENT_EXTENSIONS = [
  '.md', '.txt', '.pdf', '.rtf',
] as const;

// Files referenced by 3D model files — never enriched, never become listings on their own.
export const TEXTURE_AUX_EXTENSIONS = [
  '.bin', '.mtl', '.ktx2', '.basis',
] as const;

export function classifyExtension(ext: string): AssetKind {
  const e = ext.toLowerCase();
  if ((IMAGE_EXTENSIONS as readonly string[]).includes(e)) return 'image';
  if ((MODEL3D_EXTENSIONS as readonly string[]).includes(e)) return 'model3d';
  if ((AUDIO_EXTENSIONS as readonly string[]).includes(e)) return 'audio';
  if ((VIDEO_EXTENSIONS as readonly string[]).includes(e)) return 'video';
  if ((DOCUMENT_EXTENSIONS as readonly string[]).includes(e)) return 'document';
  return 'unknown';
}

// Format preference for picking the primary 3D file when a product has multiple formats.
export const MODEL3D_FORMAT_PREFERENCE: readonly string[] = [
  '.glb', '.vrm', '.fbx', '.obj', '.gltf', '.stl', '.ply', '.dae', '.3ds',
] as const;

// Suffix patterns used to recognize "additional views" of the same product:
//   chair_front.png, chair_side.png, chair_back.png, chair_3quarter.png, chair_01.png, ...
export const VIEW_KEYWORDS: readonly string[] = [
  'front', 'back', 'side', 'left', 'right', 'top', 'bottom',
  '3quarter', 'threequarter', 'hero', 'detail', 'closeup', 'angle',
];

// PBR map suffixes used to recognize a material set:
//   wood_albedo.png + wood_normal.png + wood_roughness.png  ->  one "Material" product.
export const PBR_MAP_SUFFIXES: readonly string[] = [
  'albedo', 'basecolor', 'base_color', 'diffuse', 'color',
  'normal', 'normalmap', 'normal_map', 'nrm', 'norm',
  'roughness', 'rough',
  'metallic', 'metalness', 'metal',
  'ao', 'ambientocclusion', 'ambient_occlusion', 'occlusion',
  'height', 'displacement', 'disp',
  'specular', 'spec',
  'emissive', 'emission',
  'opacity', 'alpha',
];
