import type { VaultEntryInput } from '../../shared/types';

/*
 * Parses password-manager exports into vault items.
 * Supported:
 *  - CSV exports from 1Password, Bitwarden, LastPass, Proton Pass, Chrome/Edge, Firefox, KeePass
 *    (columns are matched by common header names)
 *  - Bitwarden JSON export (unencrypted)
 *  - XecureAccess JSON (an array of items)
 */

export interface ImportResult {
  items: VaultEntryInput[];
  skipped: number;
}

/** RFC 4180-ish CSV parser: handles quotes, escaped quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim()));
}

const COLUMNS = {
  title: ['title', 'name', 'item name', 'account', 'entry'],
  username: ['username', 'login_username', 'login name', 'user', 'user name', 'email', 'login'],
  password: ['password', 'login_password'],
  url: ['url', 'login_uri', 'website', 'uri', 'urls', 'web site', 'hostname'],
  note: ['notes', 'note', 'extra', 'comments', 'comment'],
  tags: ['tags', 'folder', 'grouping', 'group', 'vault', 'category'],
} as const;

function hostname(url: string): string {
  try {
    return new URL(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function makeItem(f: { title?: string; username?: string; password?: string; urls?: string[]; note?: string; tags?: string[] }): VaultEntryInput | null {
  const urls = (f.urls ?? []).map((u) => u.trim()).filter(Boolean);
  const title = f.title?.trim() || (urls[0] ? hostname(urls[0]) : '') || f.username?.trim() || '';
  if (!title || (!f.password && !f.username && !urls.length && !f.note)) return null;
  return {
    title,
    username: f.username?.trim() ?? '',
    password: f.password ?? '',
    secretKey: '',
    websites: urls,
    note: f.note ?? '',
    customFields: [],
    tags: (f.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
    pinned: false,
  };
}

function fromCsv(text: string): ImportResult {
  const [header, ...rows] = parseCsv(text);
  if (!header) throw new Error('The file is empty.');
  const cols = header.map((h) => h.trim().toLowerCase());
  const find = (names: readonly string[]) => cols.findIndex((c) => names.includes(c));
  const idx = Object.fromEntries(Object.entries(COLUMNS).map(([k, names]) => [k, find(names)])) as Record<keyof typeof COLUMNS, number>;
  if (idx.password < 0 && idx.username < 0) {
    throw new Error('Couldn’t find username or password columns. Export as CSV from your password manager and try again.');
  }
  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '') : '');
  let skipped = 0;
  const items: VaultEntryInput[] = [];
  for (const r of rows) {
    const item = makeItem({
      title: cell(r, idx.title),
      username: cell(r, idx.username),
      password: cell(r, idx.password),
      urls: cell(r, idx.url).split(/[\s,]+(?=[a-z]+:\/\/)/i),
      note: cell(r, idx.note),
      tags: cell(r, idx.tags).split(/[,;/]/),
    });
    if (item) items.push(item);
    else skipped++;
  }
  return { items, skipped };
}

interface BitwardenItem {
  name?: string;
  notes?: string | null;
  favorite?: boolean;
  folderId?: string | null;
  login?: { username?: string | null; password?: string | null; uris?: { uri?: string | null }[] | null } | null;
  fields?: { name?: string; value?: string; type?: number }[] | null;
}

function fromJson(text: string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('The file isn’t valid JSON.');
  }
  let skipped = 0;
  const items: VaultEntryInput[] = [];

  // Bitwarden: { encrypted: false, folders: [...], items: [...] }
  if (data && typeof data === 'object' && !Array.isArray(data) && Array.isArray((data as { items?: unknown }).items)) {
    const bw = data as { encrypted?: boolean; folders?: { id: string; name: string }[]; items: BitwardenItem[] };
    if (bw.encrypted) throw new Error('This export is encrypted. Export again without encryption.');
    const folders = new Map((bw.folders ?? []).map((f) => [f.id, f.name]));
    for (const it of bw.items) {
      const item = makeItem({
        title: it.name,
        username: it.login?.username ?? '',
        password: it.login?.password ?? '',
        urls: (it.login?.uris ?? []).map((u) => u.uri ?? ''),
        note: it.notes ?? '',
        tags: it.folderId && folders.get(it.folderId) ? [folders.get(it.folderId)!] : [],
      });
      if (!item) {
        skipped++;
        continue;
      }
      item.pinned = Boolean(it.favorite);
      item.customFields = (it.fields ?? [])
        .filter((f) => f.name)
        .map((f) => ({ id: crypto.randomUUID(), name: f.name!, value: f.value ?? '', hidden: f.type === 1 }));
      items.push(item);
    }
    return { items, skipped };
  }

  // XecureAccess JSON: array of items
  if (Array.isArray(data)) {
    for (const raw of data as Partial<VaultEntryInput>[]) {
      if (!raw || typeof raw !== 'object' || !String(raw.title ?? '').trim()) {
        skipped++;
        continue;
      }
      items.push({
        title: String(raw.title),
        username: String(raw.username ?? ''),
        password: String(raw.password ?? ''),
        secretKey: String(raw.secretKey ?? ''),
        websites: Array.isArray(raw.websites) ? raw.websites.map(String) : [],
        note: String(raw.note ?? ''),
        customFields: Array.isArray(raw.customFields) ? raw.customFields : [],
        tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
        pinned: Boolean(raw.pinned),
      });
    }
    return { items, skipped };
  }

  throw new Error('Unrecognised JSON format.');
}

export async function parseImportFile(file: File): Promise<ImportResult> {
  if (file.size > 20 * 1024 * 1024) throw new Error('File is too large (max 20 MB).');
  const text = await file.text();
  const result = /\.json$/i.test(file.name) || /^\s*[[{]/.test(text) ? fromJson(text) : fromCsv(text);
  if (result.items.length === 0) throw new Error('No importable items were found in this file.');
  return result;
}
