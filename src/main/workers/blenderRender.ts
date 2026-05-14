import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const COMMON_WINDOWS_PATHS = [
  'C:\\Program Files\\Blender Foundation\\Blender 4.3\\blender.exe',
  'C:\\Program Files\\Blender Foundation\\Blender 4.2\\blender.exe',
  'C:\\Program Files\\Blender Foundation\\Blender 4.1\\blender.exe',
  'C:\\Program Files\\Blender Foundation\\Blender 4.0\\blender.exe',
  'C:\\Program Files\\Blender Foundation\\Blender 3.6\\blender.exe',
];

let cachedPath: string | null | undefined;

export function findBlender(): string | null {
  if (cachedPath !== undefined) return cachedPath;
  const fromEnv = process.env.BLENDER_PATH;
  if (fromEnv && fs.existsSync(fromEnv)) {
    cachedPath = fromEnv;
    return cachedPath;
  }
  for (const candidate of COMMON_WINDOWS_PATHS) {
    if (fs.existsSync(candidate)) {
      cachedPath = candidate;
      return cachedPath;
    }
  }
  cachedPath = null;
  return null;
}

export interface RenderOptions {
  inputPath: string;
  outputDir: string;
  angles?: number;
  size?: number;
  scriptPath: string;
  timeoutMs?: number;
}

export interface RenderResult {
  imagePaths: string[];
}

export class BlenderNotFoundError extends Error {
  constructor() {
    super(
      'Blender executable not found. Install Blender 3.6+ from blender.org and ensure it is in PATH, or set BLENDER_PATH env var.',
    );
    this.name = 'BlenderNotFoundError';
  }
}

export async function renderTurntable(opts: RenderOptions): Promise<RenderResult> {
  const blender = findBlender();
  if (!blender) throw new BlenderNotFoundError();
  fs.mkdirSync(opts.outputDir, { recursive: true });
  const angles = opts.angles ?? 4;
  const size = opts.size ?? 768;

  const args = [
    '--background',
    '--python', opts.scriptPath,
    '--',
    '--input', opts.inputPath,
    '--output', opts.outputDir,
    '--angles', String(angles),
    '--size', String(size),
  ];

  return new Promise((resolve, reject) => {
    const child = spawn(blender, args, { windowsHide: true });
    const stderrChunks: Buffer[] = [];
    const stdoutChunks: Buffer[] = [];
    const rendered: string[] = [];

    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error(`Blender render timed out after ${opts.timeoutMs ?? 120_000}ms`));
    }, opts.timeoutMs ?? 120_000);

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutChunks.push(chunk);
      const lines = chunk.toString('utf8').split(/\r?\n/);
      for (const line of lines) {
        if (line.startsWith('RENDERED:')) {
          rendered.push(line.slice('RENDERED:'.length).trim());
        }
      }
    });
    child.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk));

    child.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timeout);
      if (code !== 0) {
        const stderr = Buffer.concat(stderrChunks).toString('utf8');
        const stdout = Buffer.concat(stdoutChunks).toString('utf8');
        reject(new Error(`Blender exited with code ${code}.\nSTDERR: ${stderr.slice(-500)}\nSTDOUT: ${stdout.slice(-500)}`));
        return;
      }
      const expected = Array.from({ length: angles }, (_, i) =>
        path.join(opts.outputDir, `angle_${i}.png`),
      );
      const actual = expected.filter((p) => fs.existsSync(p));
      resolve({ imagePaths: actual.length > 0 ? actual : rendered });
    });
  });
}
