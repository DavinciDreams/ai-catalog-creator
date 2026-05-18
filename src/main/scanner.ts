import chokidar, { type FSWatcher } from 'chokidar';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  AUDIO_EXTENSIONS,
  DOCUMENT_EXTENSIONS,
  IMAGE_EXTENSIONS,
  MODEL3D_EXTENSIONS,
  TEXTURE_AUX_EXTENSIONS,
  VIDEO_EXTENSIONS,
  type Asset,
  type Product,
  type ScanProgress,
  type Variant,
} from '../shared/types';
import {
  assetQueries,
  productQueries,
  variantQueries,
} from './db';
import { groupFilesIntoProducts, type ScannedFile } from './grouping';
import type Database from 'better-sqlite3';

const ALL_EXTENSIONS = new Set<string>([
  ...IMAGE_EXTENSIONS,
  ...MODEL3D_EXTENSIONS,
  ...AUDIO_EXTENSIONS,
  ...VIDEO_EXTENSIONS,
  ...DOCUMENT_EXTENSIONS,
  // Texture auxiliaries (.bin, .mtl, .ktx2) are included so they can be linked
  // to their parent model by the grouping engine. They won't become products on their own.
  ...TEXTURE_AUX_EXTENSIONS,
]);

const IMAGES_ONLY_EXTENSIONS = new Set<string>([
  ...IMAGE_EXTENSIONS,
  ...DOCUMENT_EXTENSIONS,
]);

function isSupported(filePath: string, imagesOnly: boolean): boolean {
  const ext = path.extname(filePath).toLowerCase();
  if (imagesOnly) return IMAGES_ONLY_EXTENSIONS.has(ext);
  return ALL_EXTENSIONS.has(ext);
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
  imagesOnly: boolean;
  onProgress?: (p: ScanProgress) => void;
}

export class AssetScanner {
  private watcher: FSWatcher | null = null;
  private rescanScheduled = false;
  private rescanTimer: NodeJS.Timeout | null = null;

  constructor(private opts: ScannerOptions) {}

  async fullScan(): Promise<void> {
    const files: string[] = [];
    this.walk(this.opts.rootFolder, files);

    const total = files.length;
    let scanned = 0;
    const scannedFiles: ScannedFile[] = [];

    for (const file of files) {
      // Skip user-ignored paths.
      if (assetQueries.isIgnored(this.opts.db, this.opts.projectId, file)) continue;
      let stat: fs.Stats;
      try {
        stat = fs.statSync(file);
      } catch {
        continue;
      }
      scannedFiles.push({
        absolutePath: file,
        relativePath: path.relative(this.opts.rootFolder, file),
        sizeBytes: stat.size,
        mtime: stat.mtimeMs,
        hash: quickHash(file, stat.size, stat.mtimeMs),
      });
      scanned += 1;
      this.opts.onProgress?.({
        projectId: this.opts.projectId,
        scanned,
        total,
        currentFile: file,
      });
    }

    // Group into products.
    const grouped = groupFilesIntoProducts(scannedFiles, {
      projectId: this.opts.projectId,
      rootFolder: this.opts.rootFolder,
    });

    // Replace existing products/variants/assets for this project with the new set.
    // This is destructive of in-progress catalog work — acceptable for v1 since we
    // re-key on stable hashes once we have catalog state to preserve. (No users yet.)
    const db = this.opts.db;
    const now = Date.now();
    const tx = db.transaction(() => {
      const existingProducts = productQueries.listByProject(db, this.opts.projectId);
      for (const p of existingProducts) {
        productQueries.deleteById(db, p.id);
      }

      for (const g of grouped) {
        const product: Product = { ...g.product, createdAt: now, updatedAt: now };
        productQueries.upsert(db, product);

        for (const v of g.variants) {
          const variant: Variant = { ...v.variant, createdAt: now, updatedAt: now };
          variantQueries.upsert(db, variant);
          for (const a of v.assets) {
            const asset: Asset = { ...a, createdAt: now, updatedAt: now };
            assetQueries.upsert(db, asset);
          }
        }
        for (const a of g.productAssets) {
          const asset: Asset = { ...a, createdAt: now, updatedAt: now };
          assetQueries.upsert(db, asset);
        }
      }
    });
    tx();

    this.opts.onProgress?.({
      projectId: this.opts.projectId,
      scanned,
      total,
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
      } else if (entry.isFile() && isSupported(full, this.opts.imagesOnly)) {
        out.push(full);
      }
    }
  }

  startWatching(): void {
    if (this.watcher) return;
    this.watcher = chokidar.watch(this.opts.rootFolder, {
      ignoreInitial: true,
      persistent: true,
      ignored: (p) => path.basename(p).startsWith('.'),
    });
    const trigger = (filePath: string) => {
      // Don't rescan for files we wouldn't have ingested anyway (avoids burning
      // a full re-group on noise like .DS_Store, .tmp lock files, or 3D files in
      // an images-only catalog).
      if (!isSupported(filePath, this.opts.imagesOnly)) return;
      this.scheduleRescan();
    };
    this.watcher.on('add', trigger).on('change', trigger).on('unlink', trigger);
  }

  private scheduleRescan(): void {
    if (this.rescanTimer) {
      clearTimeout(this.rescanTimer);
    }
    // Debounce — re-grouping is whole-folder, so we batch filesystem events.
    this.rescanTimer = setTimeout(() => {
      this.rescanTimer = null;
      if (this.rescanScheduled) return;
      this.rescanScheduled = true;
      void this.fullScan().finally(() => {
        this.rescanScheduled = false;
      });
    }, 500);
  }

  async stop(): Promise<void> {
    if (this.rescanTimer) {
      clearTimeout(this.rescanTimer);
      this.rescanTimer = null;
    }
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }
  }
}
