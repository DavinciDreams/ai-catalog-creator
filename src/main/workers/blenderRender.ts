import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let cachedPath: string | null | undefined;
let lastCheckedPaths: string[] = [];
let configuredPath: string | null = null;

export function setConfiguredBlenderPath(blenderPath: string | null): void {
  configuredPath = blenderPath;
  cachedPath = undefined;
}

function pathEntries(): string[] {
  return (process.env.PATH ?? '')
    .split(path.delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function addIfExists(paths: string[], candidate: string): void {
  if (!paths.includes(candidate)) paths.push(candidate);
}

function blenderCandidates(): string[] {
  const candidates: string[] = [];
  const home = os.homedir();
  const roots = [
    configuredPath,
    process.env.BLENDER_PATH,
    process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'Blender Foundation') : null,
    process.env['ProgramFiles(x86)']
      ? path.join(process.env['ProgramFiles(x86)'], 'Blender Foundation')
      : null,
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Blender Foundation') : null,
    path.join(home, 'AppData', 'Local', 'Programs', 'Blender Foundation'),
  ].filter((value): value is string => Boolean(value));

  for (const root of roots) {
    if (root.toLowerCase().endsWith('blender.exe')) {
      addIfExists(candidates, root);
      continue;
    }
    if (!fs.existsSync(root)) continue;
    const direct = path.join(root, 'blender.exe');
    addIfExists(candidates, direct);
    try {
      const versions = fs
        .readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && /^blender/i.test(entry.name))
        .map((entry) => path.join(root, entry.name, 'blender.exe'))
        .sort()
        .reverse();
      for (const candidate of versions) addIfExists(candidates, candidate);
    } catch {}
  }

  for (const entry of pathEntries()) {
    addIfExists(candidates, path.join(entry, process.platform === 'win32' ? 'blender.exe' : 'blender'));
  }

  if (process.platform === 'win32') {
    addIfExists(candidates, path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WindowsApps', 'blender.exe'));
  } else if (process.platform === 'darwin') {
    addIfExists(candidates, '/Applications/Blender.app/Contents/MacOS/Blender');
  } else {
    addIfExists(candidates, '/usr/bin/blender');
    addIfExists(candidates, '/usr/local/bin/blender');
    addIfExists(candidates, '/snap/bin/blender');
  }

  return candidates.filter(Boolean);
}

export function findBlender(): string | null {
  if (cachedPath !== undefined) return cachedPath;
  lastCheckedPaths = blenderCandidates();
  for (const candidate of lastCheckedPaths) {
    if (fs.existsSync(candidate)) {
      cachedPath = candidate;
      return cachedPath;
    }
  }
  cachedPath = null;
  return null;
}

export function getBlenderSearchSummary(): string {
  if (lastCheckedPaths.length === 0) lastCheckedPaths = blenderCandidates();
  return lastCheckedPaths.slice(0, 20).join('\n');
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
  stdout: string;
  stderr: string;
  outputDirFiles: string[];
}

export class BlenderNotFoundError extends Error {
  constructor() {
    super(
      `Blender executable not found. Install Blender 3.6+ from blender.org, ensure blender.exe is on PATH, or set BLENDER_PATH to the full blender.exe path.\nChecked:\n${getBlenderSearchSummary()}`,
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
      const stderr = Buffer.concat(stderrChunks).toString('utf8');
      const stdout = Buffer.concat(stdoutChunks).toString('utf8');
      if (code !== 0) {
        reject(new Error(`Blender exited with code ${code}.\nSTDERR: ${stderr.slice(-500)}\nSTDOUT: ${stdout.slice(-500)}`));
        return;
      }
      const expected = Array.from({ length: angles }, (_, i) =>
        path.join(opts.outputDir, `angle_${i}.png`),
      );
      const actual = expected.filter((p) => fs.existsSync(p));
      const outputDirFiles = fs.existsSync(opts.outputDir) ? fs.readdirSync(opts.outputDir) : [];
      const pngFiles = outputDirFiles
        .filter((file) => file.toLowerCase().endsWith('.png'))
        .map((file) => path.join(opts.outputDir, file));
      const renderedFiles = rendered.filter((p) => fs.existsSync(p));
      resolve({
        imagePaths: actual.length > 0 ? actual : renderedFiles.length > 0 ? renderedFiles : pngFiles,
        stdout,
        stderr,
        outputDirFiles,
      });
    });
  });
}
