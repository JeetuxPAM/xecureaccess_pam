import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scrypt } from 'node:crypto';
import type { VaultEntry, VaultEntryInput, VaultStatus } from '../shared/types';
import { decrypt, encrypt, readJson, writeJson } from './store';

/*
 * Vault encryption (two layers):
 *  1. Items are encrypted with AES-256-GCM using a key derived from the user's master password (scrypt).
 *     The key only lives in main-process memory while the vault is unlocked.
 *  2. That ciphertext is wrapped again with the OS keystore (safeStorage / DPAPI), so the file is
 *     useless when copied to another machine or user account.
 * Unlocking = deriving the key and successfully authenticating the GCM ciphertext.
 */

const FILE = 'vault.json';
const MIN_MASTER_LENGTH = 8;
const MAX_IMPORT = 10_000;

interface Kdf {
  salt: string; // base64
  N: number;
  r: number;
  p: number;
}

interface VaultFileV1 {
  version: 1;
  data: string;
}
interface VaultFileV2 {
  version: 2;
  kdf: Kdf;
  /** safeStorage(base64(iv | authTag | AES-GCM ciphertext of JSON VaultEntry[])) */
  data: string;
}
type VaultFile = VaultFileV1 | VaultFileV2;

let key: Buffer | null = null;
let kdf: Kdf | null = null;
let failedAttempts = 0;

function deriveKey(password: string, k: Kdf): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize('NFKC'), Buffer.from(k.salt, 'base64'), 32, { N: k.N, r: k.r, p: k.p, maxmem: 64 * 1024 * 1024 }, (err, buf) =>
      err ? reject(err) : resolve(buf),
    ),
  );
}

function seal(plain: string, k: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', k, iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64');
}

/** Throws if the key is wrong or the data was tampered with. */
function open(sealed: string, k: Buffer): string {
  const buf = Buffer.from(sealed, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', k, buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8');
}

const readFile = () => readJson<VaultFile | null>(FILE, null);

function requireUnlocked(): Buffer {
  if (!key) throw new Error('Vault is locked.');
  return key;
}

async function load(): Promise<VaultEntry[]> {
  const k = requireUnlocked();
  const file = readFile();
  if (!file || file.version !== 2) return [];
  const { plain: sealed, shouldReEncrypt } = await decrypt(file.data);
  const entries = JSON.parse(open(sealed, k)) as VaultEntry[];
  if (shouldReEncrypt) await persist(entries);
  return entries;
}

async function persist(entries: VaultEntry[]): Promise<void> {
  const k = requireUnlocked();
  if (!kdf) throw new Error('Vault is not set up.');
  const file: VaultFileV2 = { version: 2, kdf, data: await encrypt(seal(JSON.stringify(entries), k)) };
  writeJson(FILE, file);
}

/** Serialize all vault operations so concurrent IPC calls can't interleave read-modify-write. */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

const status = (): VaultStatus => ({ hasMaster: readFile()?.version === 2, unlocked: key !== null });

function sanitize(input: VaultEntryInput): VaultEntryInput {
  const title = String(input.title ?? '').trim();
  if (!title) throw new Error('Title is required.');
  return {
    id: input.id,
    title,
    username: String(input.username ?? ''),
    password: String(input.password ?? ''),
    secretKey: String(input.secretKey ?? ''),
    note: String(input.note ?? ''),
    websites: (input.websites ?? []).map((w) => String(w).trim()).filter((w) => w && w !== 'https://'),
    customFields: (input.customFields ?? [])
      .filter((f) => f && (String(f.name ?? '').trim() || f.value))
      .map((f) => ({ id: f.id || randomUUID(), name: String(f.name ?? '').trim(), value: String(f.value ?? ''), hidden: Boolean(f.hidden) })),
    tags: [...new Set((input.tags ?? []).map((t) => String(t).trim().toLowerCase()).filter(Boolean))],
    pinned: Boolean(input.pinned),
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const vault = {
  status: () => serial(async () => status()),

  setup: (password: string) =>
    serial(async () => {
      const file = readFile();
      if (file?.version === 2) throw new Error('A master password is already set.');
      if (typeof password !== 'string' || password.length < MIN_MASTER_LENGTH) {
        throw new Error(`Master password must be at least ${MIN_MASTER_LENGTH} characters.`);
      }
      // Carry over items saved before master passwords existed (v1 = OS-keystore only).
      const legacy: VaultEntry[] = file?.version === 1 ? JSON.parse((await decrypt(file.data)).plain) : [];
      kdf = { salt: randomBytes(16).toString('base64'), N: 2 ** 15, r: 8, p: 1 };
      key = await deriveKey(password, kdf);
      await persist(legacy);
      failedAttempts = 0;
      return status();
    }),

  unlock: (password: string) =>
    serial(async () => {
      const file = readFile();
      if (!file || file.version !== 2) throw new Error('Vault is not set up.');
      if (failedAttempts > 0) await sleep(Math.min(failedAttempts, 10) * 500); // slow down guessing
      const candidate = await deriveKey(String(password ?? ''), file.kdf);
      try {
        open((await decrypt(file.data)).plain, candidate);
      } catch {
        candidate.fill(0);
        failedAttempts++;
        throw new Error('Incorrect master password.');
      }
      key = candidate;
      kdf = file.kdf;
      failedAttempts = 0;
      return status();
    }),

  lock: () =>
    serial(async () => {
      key?.fill(0);
      key = null;
      return status();
    }),

  list: () => serial(load),

  save: (raw: VaultEntryInput) =>
    serial(async () => {
      const input = sanitize(raw);
      const entries = await load();
      const now = new Date().toISOString();
      const idx = input.id ? entries.findIndex((e) => e.id === input.id) : -1;
      let saved: VaultEntry;
      if (idx >= 0) {
        saved = { ...entries[idx], ...input, id: entries[idx].id, updatedAt: now };
        entries[idx] = saved;
      } else {
        saved = { ...input, id: randomUUID(), createdAt: now, updatedAt: now };
        entries.push(saved);
      }
      await persist(entries);
      return saved;
    }),

  importMany: (raws: VaultEntryInput[]) =>
    serial(async () => {
      if (!Array.isArray(raws) || raws.length === 0) throw new Error('Nothing to import.');
      if (raws.length > MAX_IMPORT) throw new Error(`Import is limited to ${MAX_IMPORT} items at a time.`);
      const entries = await load();
      const now = new Date().toISOString();
      const added = raws.map((r): VaultEntry => ({ ...sanitize({ ...r, id: undefined }), id: randomUUID(), createdAt: now, updatedAt: now }));
      await persist([...entries, ...added]);
      return added;
    }),

  remove: (id: string) =>
    serial(async () => {
      await persist((await load()).filter((e) => e.id !== id));
    }),

  setPinned: (id: string, pinned: boolean) =>
    serial(async () => {
      const entries = await load();
      const entry = entries.find((e) => e.id === id);
      if (!entry) throw new Error('Entry not found.');
      entry.pinned = pinned;
      await persist(entries);
      return entry;
    }),
};
