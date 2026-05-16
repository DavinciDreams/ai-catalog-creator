export type AssetKind = 'image' | 'model3d' | 'audio' | 'video' | 'unknown';

export type AssetStatus =
  | 'discovered'
  | 'preparing'
  | 'enriching'
  | 'ready'
  | 'error';

export interface Asset {
  id: string;
  projectId: string;
  absolutePath: string;
  relativePath: string;
  filename: string;
  extension: string;
  kind: AssetKind;
  sizeBytes: number;
  mtime: number;
  hash: string | null;
  thumbnailPath: string | null;
  status: AssetStatus;
  errorMessage: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface CatalogEntry {
  assetId: string;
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
  assetId: string;
  status: AssetStatus;
  message: string | null;
  completed: number;
  total: number;
}

export const IMAGE_EXTENSIONS = [
  '.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.tiff', '.tif',
] as const;

export const MODEL3D_EXTENSIONS = [
  '.glb', '.gltf', '.obj', '.fbx', '.stl', '.ply', '.dae', '.3ds',
] as const;

export const AUDIO_EXTENSIONS = [
  '.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac',
] as const;

export const VIDEO_EXTENSIONS = [
  '.mp4', '.mov', '.webm', '.mkv', '.avi',
] as const;

export function classifyExtension(ext: string): AssetKind {
  const e = ext.toLowerCase();
  if ((IMAGE_EXTENSIONS as readonly string[]).includes(e)) return 'image';
  if ((MODEL3D_EXTENSIONS as readonly string[]).includes(e)) return 'model3d';
  if ((AUDIO_EXTENSIONS as readonly string[]).includes(e)) return 'audio';
  if ((VIDEO_EXTENSIONS as readonly string[]).includes(e)) return 'video';
  return 'unknown';
}
