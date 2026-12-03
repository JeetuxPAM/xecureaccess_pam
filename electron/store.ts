import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/** Small JSON-file store in the user's app-data folder. Writes are atomic (tmp + rename). */
export function readJson<T>(file: string, fallback: T): T {
  const p = path.join(app.getPath('userData'), file);
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

export function writeJson(file: string, data: unknown): void {
  const p = path.join(app.getPath('userData'), file);
  const tmp = `${p}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, p);
}

/** Encrypts with the OS keystore (DPAPI on Windows, Keychain on macOS, libsecret on Linux). */
export async function encrypt(plain: string): Promise<string> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) {
    throw new Error('OS-level encryption is not available on this device; refusing to store secrets in plain text.');
  }
  return (await safeStorage.encryptStringAsync(plain)).toString('base64');
}

/** Returns the plaintext and whether the OS rotated its key (caller should re-encrypt and save). */
export async function decrypt(cipher: string): Promise<{ plain: string; shouldReEncrypt: boolean }> {
  const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(Buffer.from(cipher, 'base64'));
  return { plain: result, shouldReEncrypt };
}

export const isEncryptionAvailable = () => safeStorage.isAsyncEncryptionAvailable();
