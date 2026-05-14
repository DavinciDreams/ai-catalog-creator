import { safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { ProviderId } from '../shared/types';

interface KeyFile {
  version: 1;
  keys: Record<string, string>;
}

export class KeyStore {
  private filePath: string;

  constructor(userDataDir: string) {
    fs.mkdirSync(userDataDir, { recursive: true });
    this.filePath = path.join(userDataDir, 'keys.enc.json');
  }

  private read(): KeyFile {
    if (!fs.existsSync(this.filePath)) {
      return { version: 1, keys: {} };
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as KeyFile;
      if (parsed.version !== 1) return { version: 1, keys: {} };
      return parsed;
    } catch {
      return { version: 1, keys: {} };
    }
  }

  private write(data: KeyFile): void {
    fs.writeFileSync(this.filePath, JSON.stringify(data, null, 2), 'utf8');
  }

  setKey(providerId: ProviderId, plaintext: string): void {
    const file = this.read();
    if (!safeStorage.isEncryptionAvailable()) {
      file.keys[providerId] = `plain:${Buffer.from(plaintext).toString('base64')}`;
    } else {
      const encrypted = safeStorage.encryptString(plaintext);
      file.keys[providerId] = `enc:${encrypted.toString('base64')}`;
    }
    this.write(file);
  }

  getKey(providerId: ProviderId): string | null {
    const file = this.read();
    const stored = file.keys[providerId];
    if (!stored) return null;
    if (stored.startsWith('plain:')) {
      return Buffer.from(stored.slice('plain:'.length), 'base64').toString('utf8');
    }
    if (stored.startsWith('enc:')) {
      if (!safeStorage.isEncryptionAvailable()) return null;
      const enc = Buffer.from(stored.slice('enc:'.length), 'base64');
      try {
        return safeStorage.decryptString(enc);
      } catch {
        return null;
      }
    }
    return null;
  }

  hasKey(providerId: ProviderId): boolean {
    return this.getKey(providerId) !== null;
  }
}
