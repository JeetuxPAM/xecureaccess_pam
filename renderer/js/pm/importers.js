/*
 * Parses password-manager exports into vault items.
 * Supported:
 *  - CSV exports from 1Password, Bitwarden, LastPass, Proton Pass, Chrome/Edge, Firefox, KeePass
 *    (columns are matched by common header names)
 *  - Bitwarden JSON export (unencrypted)
 *  - XecureAccess JSON (an array of items)
 * Every parser returns { items, skipped }.
 */

/** RFC 4180-ish CSV parser: handles quotes, escaped quotes, commas and newlines inside quotes. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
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
};

function hostname(url) {
  try {
    return new URL(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function makeItem(f) {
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

function fromCsv(text) {
  const [header, ...rows] = parseCsv(text);
  if (!header) throw new Error('The file is empty.');
  const cols = header.map((c) => c.trim().toLowerCase());
  const find = (names) => cols.findIndex((c) => names.includes(c));
  const idx = Object.fromEntries(Object.entries(COLUMNS).map(([k, names]) => [k, find(names)]));
  if (idx.password < 0 && idx.username < 0) {
    throw new Error('Couldn’t find username or password columns. Export as CSV from your password manager and try again.');
  }
  const cell = (r, i) => (i >= 0 ? (r[i] ?? '') : '');
  let skipped = 0;
  const items = [];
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

function fromJson(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('The file isn’t valid JSON.');
  }
  let skipped = 0;
  const items = [];

  // Bitwarden: { encrypted: false, folders: [...], items: [...] }
  if (data && typeof data === 'object' && !Array.isArray(data) && Array.isArray(data.items)) {
    if (data.encrypted) throw new Error('This export is encrypted. Export again without encryption.');
    const folders = new Map((data.folders ?? []).map((f) => [f.id, f.name]));
    for (const it of data.items) {
      const item = makeItem({
        title: it.name,
        username: it.login?.username ?? '',
        password: it.login?.password ?? '',
        urls: (it.login?.uris ?? []).map((u) => u.uri ?? ''),
        note: it.notes ?? '',
        tags: it.folderId && folders.get(it.folderId) ? [folders.get(it.folderId)] : [],
      });
      if (!item) {
        skipped++;
        continue;
      }
      item.pinned = Boolean(it.favorite);
      item.customFields = (it.fields ?? [])
        .filter((f) => f.name)
        .map((f) => ({ id: crypto.randomUUID(), name: f.name, value: f.value ?? '', hidden: f.type === 1 }));
      items.push(item);
    }
    return { items, skipped };
  }

  // XecureAccess JSON: array of items
  if (Array.isArray(data)) {
    for (const raw of data) {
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

/** Read an export file and return { items, skipped }. */
export async function parseImportFile(file) {
  if (file.size > 20 * 1024 * 1024) throw new Error('File is too large (max 20 MB).');
  const text = await file.text();
  const result = /\.json$/i.test(file.name) || /^\s*[[{]/.test(text) ? fromJson(text) : fromCsv(text);
  if (result.items.length === 0) throw new Error('No importable items were found in this file.');
  return result;
}
