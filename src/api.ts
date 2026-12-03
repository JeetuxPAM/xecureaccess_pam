import type { ProtocolConfig, VaultEntry, XecureApi } from '../shared/types';

declare global {
  interface Window {
    xecure?: XecureApi;
  }
}

/**
 * In Electron the preload script exposes `window.xecure` (encrypted on disk via the OS keystore).
 * When the renderer is opened in a plain browser (`npm run dev:web`) we fall back to an
 * in-memory/localStorage mock so the UI can be developed without Electron.
 * The mock is NOT secure and is never used in the packaged app.
 */
function browserMock(): XecureApi {
  const key = (k: string) => `xecure-dev:${k}`;
  const get = <T,>(k: string, fb: T): T => {
    try {
      const raw = localStorage.getItem(key(k));
      return raw ? (JSON.parse(raw) as T) : fb;
    } catch {
      return fb;
    }
  };
  const set = (k: string, v: unknown) => {
    try {
      localStorage.setItem(key(k), JSON.stringify(v));
    } catch {
      /* ignore */
    }
  };

  return {
    vault: {
      async list() {
        return get<VaultEntry[]>('vault', []);
      },
      async save(input) {
        if (!input.title.trim()) throw new Error('Title is required.');
        const all = get<VaultEntry[]>('vault', []);
        const now = new Date().toISOString();
        const existing = all.find((e) => e.id === input.id);
        const saved: VaultEntry = existing
          ? { ...existing, ...input, id: existing.id, updatedAt: now }
          : { ...input, id: crypto.randomUUID(), createdAt: now, updatedAt: now };
        set('vault', existing ? all.map((e) => (e.id === saved.id ? saved : e)) : [...all, saved]);
        return saved;
      },
      async remove(id) {
        set('vault', get<VaultEntry[]>('vault', []).filter((e) => e.id !== id));
      },
      async setPinned(id, pinned) {
        const all = get<VaultEntry[]>('vault', []);
        const e = all.find((x) => x.id === id);
        if (!e) throw new Error('Entry not found.');
        e.pinned = pinned;
        set('vault', all);
        return e;
      },
      async isEncrypted() {
        return false;
      },
    },
    protocols: {
      async get() {
        return get<ProtocolConfig>('protocols', { rdp: { mstsc: { executablePath: 'C:\\Windows\\System32\\mstsc.exe', arguments: '', configuredAt: new Date().toISOString() } } });
      },
      async configure(protocolId, clientId, cfg) {
        const all = await this.get();
        all[protocolId] = { ...(all[protocolId] ?? {}), [clientId]: { ...cfg, configuredAt: new Date().toISOString() } };
        set('protocols', all);
        return all;
      },
      async browseExecutable() {
        return null;
      },
    },
    device: {
      async get() {
        return get('device', { serverUrl: '', registered: false });
      },
      async register(serverUrl, secretKey) {
        if (!/^https:\/\//i.test(serverUrl)) throw new Error('PAM server URL must use https://');
        if (!secretKey.trim()) throw new Error('Secret key is required.');
        const d = { serverUrl, registered: true, registeredAt: new Date().toISOString() };
        set('device', d);
        return d;
      },
    },
    clipboard: {
      async copySecret(text, ms = 30_000) {
        await navigator.clipboard.writeText(text);
        setTimeout(async () => {
          try {
            if ((await navigator.clipboard.readText()) === text) await navigator.clipboard.writeText('');
          } catch {
            /* permission denied: ignore */
          }
        }, ms);
      },
    },
  };
}

export const api: XecureApi = window.xecure ?? browserMock();
export const isElectron = Boolean(window.xecure);
