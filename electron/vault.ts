import { randomUUID } from 'node:crypto';
import type { VaultEntry, VaultEntryInput } from '../shared/types';
import { decrypt, encrypt, readJson, writeJson } from './store';

const FILE = 'vault.json';

interface VaultFile {
  version: 1;
  /** base64 ciphertext (OS keystore) of JSON.stringify(VaultEntry[]) */
  data: string;
}

async function load(): Promise<VaultEntry[]> {
  const file = readJson<VaultFile | null>(FILE, null);
  if (!file?.data) return [];
  const { plain, shouldReEncrypt } = await decrypt(file.data);
  const entries = JSON.parse(plain) as VaultEntry[];
  if (shouldReEncrypt) await persist(entries);
  return entries;
}

async function persist(entries: VaultEntry[]): Promise<void> {
  const file: VaultFile = { version: 1, data: await encrypt(JSON.stringify(entries)) };
  writeJson(FILE, file);
}

/** Serialize all vault operations so concurrent IPC calls can't interleave read-modify-write. */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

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
      .filter((f) => f.name.trim() || f.value)
      .map((f) => ({ id: f.id || randomUUID(), name: f.name.trim(), value: f.value, hidden: Boolean(f.hidden) })),
    tags: [...new Set((input.tags ?? []).map((t) => String(t).trim().toLowerCase()).filter(Boolean))],
    pinned: Boolean(input.pinned),
  };
}

export const vault = {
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
