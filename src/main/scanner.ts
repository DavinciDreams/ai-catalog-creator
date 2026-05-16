import chokidar, { type FSWatcher } from 'chokidar';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID as uuid } from 'node:crypto';
import {
  AUDIO_EXTENSIONS,
  IMAGE_EXTENSIONS,
  MODEL3D_EXTENSIONS,
  VIDEO_EXTENSIONS,
  classifyExtension,
  type Asset,
  type ScanProgress,
} from '../shared/types';
import { assetQueries } from './db';
import type Database from 'better-sqlite3';

const ALL_EXTENSIONS = new Set<string>([
  ...IMAGE_EXTENSIONS,
  ...MODEL3D_EXTENSIONS,
  ...AUDIO_EXTENSIONS,
  ...VIDEO_EXTENSIONS,
]);

function isSupported(filePath: string): boolean {
  return ALL_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

function quickHash(filePath: string, sizeBytes: number, mtime: number): string {
  const h = createHash('sha1');
  h.update(filePath);
  h.update(String(sizeBytes));
  h.update(String(mtime));
  return h.digest('hex');
}

export interface ScannerOptions {
  projectId: string;
  rootFolder: string;
  db: Database.Database;
  onProgress?: (p: ScanProgress) => void;
  onAssetAdded?: (asset: Asset) => void;
  onAssetRemoved?: (assetId: string) => void;
}

export class AssetScanner {
  private watcher: FSWatcher | null = null;
  private scanned = 0;
  private total = 0;

  constructor(private opts: ScannerOptions) {}

  async fullScan(): Promise<void> {
    const files: string[] = [];
    this.walk(this.opts.rootFolder, files);
    this.total = files.length;
    this.scanned = 0;
    for (const file of files) {
      this.ingestFile(file);
      this.scanned += 1;
      this.opts.onProgress?.({
        projectId: this.opts.projectId,
        scanned: this.scanned,
        total: this.total,
        currentFile: file,
      });
    }
    this.opts.onProgress?.({
      projectId: this.opts.projectId,
      scanned: this.scanned,
      total: this.total,
      currentFile: null,
    });
  }

  private walk(dir: string, out: string[]): void {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        this.walk(full, out);
      } else if (entry.isFile() && isSupported(full)) {
        out.push(full);
      }
    }
  }

  private ingestFile(filePath: string): Asset | null {
    if (assetQueries.isIgnored(this.opts.db, this.opts.projectId, filePath)) return null;
    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
    } catch {
      return null;
    }
    const ext = path.extname(filePath).toLowerCase();
    const kind = classifyExtension(ext);
    if (kind === 'unknown') return null;

    const now = Date.now();
    const existing = assetQueries.getByPath(this.opts.db, filePath);
    const asset: Asset = {
      id: existing?.id ?? uuid(),
      projectId: this.opts.projectId,
      absolutePath: filePath,
      relativePath: path.relative(this.opts.rootFolder, filePath),
      filename: path.basename(filePath),
      extension: ext,
      kind,
      sizeBytes: stat.size,
      mtime: stat.mtimeMs,
      hash: quickHash(filePath, stat.size, stat.mtimeMs),
      thumbnailPath: existing?.thumbnailPath ?? null,
      status: existing?.status ?? 'discovered',
      errorMessage: existing?.errorMessage ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    assetQueries.upsert(this.opts.db, asset);
    if (!existing) {
      this.opts.onAssetAdded?.(asset);
    }
    return asset;
  }

  startWatching(): void {
    if (this.watcher) return;
    this.watcher = chokidar.watch(this.opts.rootFolder, {
      ignoreInitial: true,
      persistent: true,
      ignored: (p) => path.basename(p).startsWith('.'),
    });
    this.watcher
      .on('add', (filePath) => {
        if (!isSupported(filePath)) return;
        this.ingestFile(filePath);
      })
      .on('change', (filePath) => {
        if (!isSupported(filePath)) return;
        this.ingestFile(filePath);
      })
      .on('unlink', (filePath) => {
        const a = assetQueries.getByPath(this.opts.db, filePath);
        if (a) {
          assetQueries.deleteById(this.opts.db, a.id);
          this.opts.onAssetRemoved?.(a.id);
        }
      });
  }

  async stop(): Promise<void> {
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }
  }
}
