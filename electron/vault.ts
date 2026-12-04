import { app } from 'electron';
import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scrypt } from 'node:crypto';
import { TAG_COLORS, defaultTagColor, type AuthResult, type SavedTags, type TagColor, type VaultEntry, type VaultEntryInput, type VaultStatus } from '../shared/types';
import { decrypt, encrypt, readJson, writeJson } from './store';

/*
 * Vault encryption
 *  - Items are encrypted with AES-256-GCM under a random 256-bit data key (DEK).
 *  - The DEK is stored twice, each copy sealed (AES-256-GCM) with a key derived via scrypt from:
 *      a) the account password  -> normal sign-in
 *      b) the recovery key       -> "Forgot password": set a new password without losing data
 *  - The item ciphertext is additionally wrapped with the OS keystore (safeStorage / DPAPI), so the
 *    file is useless when copied to another machine or Windows account.
 *  - The DEK only lives in main-process memory while the vault is unlocked.
 * Neither the password nor the recovery key is stored. Wrong credentials fail GCM authentication.
 */

const FILE = 'vault.json';
const MIN_PASSWORD_LENGTH = 8;
const MAX_IMPORT = 10_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
/** Pre-release format: items sealed directly with the password-derived key. Upgraded on sign-in. */
interface VaultFileV2 {
  version: 2;
  kdf: Kdf;
  data: string;
}
interface VaultFileV3 {
  version: 3;
  email: string;
  passwordKdf: Kdf;
  recoveryKdf: Kdf;
  /** DEK sealed with the password-derived key */
  dekByPassword: string;
  /** DEK sealed with the recovery-key-derived key */
  dekByRecovery: string;
  /** safeStorage(base64(iv | tag | AES-GCM(JSON { entries, tags }, DEK))). Older vaults hold a bare VaultEntry[]. */
  data: string;
}
type VaultFile = VaultFileV1 | VaultFileV2 | VaultFileV3;

let dek: Buffer | null = null;
let failedAttempts = 0;

/* ---------- timed session ---------- */
/** Access lasts this long after sign-in; then the data key is wiped and the user must sign in again. */
// XA_SESSION_MS shortens the session for testing; ignored in packaged builds.
export const SESSION_MS = (!app.isPackaged && Number(process.env.XA_SESSION_MS)) || 10 * 60 * 1000;
let expiresAt: number | null = null;
let expiryTimer: NodeJS.Timeout | null = null;

function endSession() {
  dek?.fill(0);
  dek = null;
  expiresAt = null;
  if (expiryTimer) clearTimeout(expiryTimer);
  expiryTimer = null;
}

function startSession() {
  if (expiryTimer) clearTimeout(expiryTimer);
  expiresAt = Date.now() + SESSION_MS;
  expiryTimer = setTimeout(endSession, SESSION_MS);
}

/* ---------- crypto helpers ---------- */
const newKdf = (): Kdf => ({ salt: randomBytes(16).toString('base64'), N: 2 ** 15, r: 8, p: 1 });

function deriveKey(secret: string, k: Kdf): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(secret.normalize('NFKC'), Buffer.from(k.salt, 'base64'), 32, { N: k.N, r: k.r, p: k.p, maxmem: 64 * 1024 * 1024 }, (err, buf) =>
      err ? reject(err) : resolve(buf),
    ),
  );
}

function seal(plain: Buffer | string, k: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', k, iv);
  const ct = Buffer.concat([cipher.update(typeof plain === 'string' ? Buffer.from(plain, 'utf8') : plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64');
}

/** Throws if the key is wrong or the data was tampered with. */
function open(sealed: string, k: Buffer): Buffer {
  const buf = Buffer.from(sealed, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', k, buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]);
}

/** 32 Crockford-base32 characters (160 bits) shown as 8 groups of 4, e.g. 7K3Q-…  */
function generateRecoveryKey(): string {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  const bytes = randomBytes(20);
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out.match(/.{4}/g)!.join('-');
}

/** Accept the key with or without dashes/spaces, any case; map commonly confused characters. */
const normalizeRecoveryKey = (k: string) =>
  String(k ?? '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');

const normalizeEmail = (e: string) => String(e ?? '').trim().toLowerCase();

/* ---------- file helpers ---------- */
const readFile = () => readJson<VaultFile | null>(FILE, null);

function readV3(): VaultFileV3 {
  const f = readFile();
  if (!f || f.version !== 3) throw new Error('Vault is not set up.');
  return f;
}

function requireUnlocked(): Buffer {
  // Belt and braces: the timer can fire late (e.g. after the machine sleeps), so check the clock too.
  if (expiresAt !== null && Date.now() >= expiresAt) {
    endSession();
    throw new Error('Your session has expired. Sign in again.');
  }
  if (!dek) throw new Error('Vault is locked.');
  return dek;
}

/** What is encrypted inside the vault: the items plus the saved tags (which outlive their items). */
interface VaultData {
  entries: VaultEntry[];
  tags: SavedTags;
}

/** Null-prototype map, so a tag named like "__proto__" is stored like any other. */
const newTags = (): SavedTags => Object.create(null);

const isTagColor = (c: unknown): c is TagColor => typeof c === 'string' && (TAG_COLORS as readonly string[]).includes(c);

/** Add every tag on `entry` to the saved tags. A color set on the item wins; otherwise keep the saved one. */
function rememberTags(tags: SavedTags, entry: Pick<VaultEntry, 'tags' | 'tagColors'>) {
  for (const t of entry.tags) {
    const c = entry.tagColors?.[t];
    tags[t] = isTagColor(c) ? c : Object.prototype.hasOwnProperty.call(tags, t) ? tags[t] : defaultTagColor(t);
  }
}

/** Saved tags for vaults written before tags were stored on their own: every tag the items use. */
function tagsFromEntries(entries: VaultEntry[]): SavedTags {
  const tags = newTags();
  [...entries].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)).forEach((e) => rememberTags(tags, e));
  return tags;
}

/** Older vaults stored a bare item array. */
function toVaultData(parsed: unknown): VaultData {
  if (Array.isArray(parsed)) return { entries: parsed as VaultEntry[], tags: tagsFromEntries(parsed as VaultEntry[]) };
  const d = parsed as Partial<VaultData>;
  const entries = Array.isArray(d.entries) ? d.entries : [];
  const tags = newTags();
  for (const [t, c] of Object.entries(d.tags ?? {})) tags[t] = isTagColor(c) ? c : defaultTagColor(t);
  return { entries, tags };
}

async function load(): Promise<VaultData> {
  const k = requireUnlocked();
  const file = readV3();
  const { plain, shouldReEncrypt } = await decrypt(file.data);
  const data = toVaultData(JSON.parse(open(plain, k).toString('utf8')));
  if (shouldReEncrypt) await persist(data);
  return data;
}

async function persist(data: VaultData, header?: Omit<VaultFileV3, 'data'>): Promise<void> {
  const k = requireUnlocked();
  const { data: _old, ...current } = header ? { ...header, data: '' } : readV3();
  const file: VaultFileV3 = { ...current, data: await encrypt(seal(JSON.stringify(data), k)) };
  writeJson(FILE, file);
}

/** Create a v3 vault around `entries` with a fresh DEK; returns the recovery key to show once. */
async function createV3(email: string, password: string, entries: VaultEntry[]): Promise<string> {
  const recoveryKey = generateRecoveryKey();
  const passwordKdf = newKdf();
  const recoveryKdf = newKdf();
  const newDek = randomBytes(32);
  const header: Omit<VaultFileV3, 'data'> = {
    version: 3,
    email,
    passwordKdf,
    recoveryKdf,
    dekByPassword: seal(newDek, await deriveKey(password, passwordKdf)),
    dekByRecovery: seal(newDek, await deriveKey(normalizeRecoveryKey(recoveryKey), recoveryKdf)),
  };
  dek = newDek;
  await persist({ entries, tags: tagsFromEntries(entries) }, header);
  return recoveryKey;
}

/** Serialize all vault operations so concurrent IPC calls can't interleave read-modify-write. */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

function status(): VaultStatus {
  const f = readFile();
  if (expiresAt !== null && Date.now() >= expiresAt) endSession();
  const session = dek !== null ? { unlocked: true, expiresAt: expiresAt ?? undefined } : { unlocked: false };
  if (f?.version === 3) return { hasAccount: true, email: f.email, ...session };
  if (f?.version === 2) return { hasAccount: true, ...session };
  return { hasAccount: false, unlocked: false };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function throttle() {
  if (failedAttempts > 0) await sleep(Math.min(failedAttempts, 10) * 500); // slow down guessing
}

function validateNew(email: string, password: string) {
  if (!EMAIL_RE.test(email)) throw new Error('Enter a valid email address.');
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
}

function sanitize(input: VaultEntryInput): VaultEntryInput {
  const title = String(input.title ?? '').trim();
  if (!title) throw new Error('Title is required.');
  const tags = [...new Set((input.tags ?? []).map((t) => String(t).trim().toLowerCase()).filter(Boolean))];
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
    tags,
    tagColors: Object.fromEntries(
      tags.flatMap((t) => {
        const c = input.tagColors?.[t];
        return typeof c === 'string' && (TAG_COLORS as readonly string[]).includes(c) ? [[t, c as TagColor]] : [];
      }),
    ),
    pinned: Boolean(input.pinned),
  };
}

export const vault = {
  status: () => serial(async () => status()),

  setup: (rawEmail: string, password: string) =>
    serial(async (): Promise<AuthResult> => {
      const email = normalizeEmail(rawEmail);
      validateNew(email, password);
      const file = readFile();
      if (file && file.version !== 1) throw new Error('An account already exists on this device. Sign in instead.');
      // Carry over items saved before accounts existed (v1 = OS-keystore only).
      const legacy: VaultEntry[] = file?.version === 1 ? JSON.parse((await decrypt(file.data)).plain) : [];
      const recoveryKey = await createV3(email, password, legacy);
      failedAttempts = 0;
      startSession();
      return { status: status(), recoveryKey };
    }),

  unlock: (rawEmail: string, password: string) =>
    serial(async (): Promise<AuthResult> => {
      const email = normalizeEmail(rawEmail);
      const file = readFile();
      if (!file || file.version === 1) throw new Error('No account on this device yet. Create one first.');
      await throttle();
      const fail = () => {
        failedAttempts++;
        return new Error('Incorrect email or password.');
      };

      if (file.version === 2) {
        // Upgrade the pre-release format: the old key was derived from the password directly.
        if (!EMAIL_RE.test(email)) throw new Error('Enter a valid email address.');
        let entries: VaultEntry[];
        try {
          const oldKey = await deriveKey(String(password ?? ''), file.kdf);
          entries = JSON.parse(open((await decrypt(file.data)).plain, oldKey).toString('utf8'));
        } catch {
          throw fail();
        }
        const recoveryKey = await createV3(email, password, entries);
        failedAttempts = 0;
        startSession();
        return { status: status(), recoveryKey };
      }

      if (email !== file.email) {
        await deriveKey(String(password ?? ''), file.passwordKdf); // same timing as a wrong password
        throw fail();
      }
      try {
        dek = open(file.dekByPassword, await deriveKey(String(password ?? ''), file.passwordKdf));
      } catch {
        throw fail();
      }
      failedAttempts = 0;
      startSession();
      return { status: status() };
    }),

  recover: (rawEmail: string, recoveryKey: string, newPassword: string) =>
    serial(async (): Promise<AuthResult> => {
      const email = normalizeEmail(rawEmail);
      validateNew(email, newPassword);
      const file = readV3();
      await throttle();
      let recovered: Buffer;
      try {
        if (email !== file.email) throw new Error('email');
        recovered = open(file.dekByRecovery, await deriveKey(normalizeRecoveryKey(recoveryKey), file.recoveryKdf));
      } catch {
        failedAttempts++;
        throw new Error('Incorrect email or recovery key.');
      }
      const passwordKdf = newKdf();
      const updated: VaultFileV3 = {
        ...file,
        passwordKdf,
        dekByPassword: seal(recovered, await deriveKey(newPassword, passwordKdf)),
      };
      writeJson(FILE, updated);
      dek = recovered;
      failedAttempts = 0;
      startSession();
      return { status: status() };
    }),

  lock: () =>
    serial(async () => {
      endSession();
      return status();
    }),

  list: () => serial(async () => (await load()).entries),

  tags: () => serial(async () => ({ ...(await load()).tags })),

  save: (raw: VaultEntryInput) =>
    serial(async () => {
      const input = sanitize(raw);
      const data = await load();
      const { entries } = data;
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
      rememberTags(data.tags, saved);
      await persist(data);
      return saved;
    }),

  importMany: (raws: VaultEntryInput[]) =>
    serial(async () => {
      if (!Array.isArray(raws) || raws.length === 0) throw new Error('Nothing to import.');
      if (raws.length > MAX_IMPORT) throw new Error(`Import is limited to ${MAX_IMPORT} items at a time.`);
      const data = await load();
      const now = new Date().toISOString();
      const added = raws.map((r): VaultEntry => ({ ...sanitize({ ...r, id: undefined }), id: randomUUID(), createdAt: now, updatedAt: now }));
      // Tags already in this vault keep their color; new ones take the imported color, if any.
      for (const e of added) {
        e.tagColors = Object.fromEntries(Object.entries(e.tagColors ?? {}).filter(([t]) => !Object.prototype.hasOwnProperty.call(data.tags, t)));
        rememberTags(data.tags, e);
      }
      await persist({ entries: [...data.entries, ...added], tags: data.tags });
      return added;
    }),

  /** Removing an item keeps its tags: they are deleted only with deleteTag. */
  remove: (id: string) =>
    serial(async () => {
      const data = await load();
      await persist({ ...data, entries: data.entries.filter((e) => e.id !== id) });
    }),

  deleteTag: (raw: string) =>
    serial(async () => {
      const tag = String(raw ?? '').trim().toLowerCase();
      const data = await load();
      delete data.tags[tag];
      // updatedAt is left alone so removing a tag doesn't reorder the Recent list.
      data.entries = data.entries.map((e) => {
        if (!e.tags.includes(tag)) return e;
        const tagColors = { ...e.tagColors };
        delete tagColors[tag];
        return { ...e, tags: e.tags.filter((t) => t !== tag), tagColors };
      });
      await persist(data);
      return data.entries;
    }),

  setPinned: (id: string, pinned: boolean) =>
    serial(async () => {
      const data = await load();
      const entry = data.entries.find((e) => e.id === id);
      if (!entry) throw new Error('Entry not found.');
      entry.pinned = pinned;
      await persist(data);
      return entry;
    }),
};
