import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const THUMB_SIZE = 768;

export async function makeImageThumbnail(srcPath: string, outDir: string): Promise<string> {
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `${path.basename(srcPath, path.extname(srcPath))}.jpg`);
  await sharp(srcPath)
    .rotate()
    .resize(THUMB_SIZE, THUMB_SIZE, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toFile(outPath);
  return outPath;
}

export async function imageToBuffer(srcPath: string, maxDim = THUMB_SIZE): Promise<{ buffer: Buffer; mimeType: string }> {
  const buffer = await sharp(srcPath)
    .rotate()
    .resize(maxDim, maxDim, { fit: 'inside', withoutEnlargement: true })
    .png({ compressionLevel: 8 })
    .toBuffer();
  return { buffer, mimeType: 'image/png' };
}

export async function imageToJpegBuffer(srcPath: string, maxDim = THUMB_SIZE): Promise<{ buffer: Buffer; mimeType: string }> {
  const buffer = await sharp(srcPath)
    .rotate()
    .resize(maxDim, maxDim, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer();
  return { buffer, mimeType: 'image/jpeg' };
}
