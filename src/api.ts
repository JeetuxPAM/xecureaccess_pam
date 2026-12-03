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

  // Preview-only master password check (PBKDF2 hash in localStorage). Items themselves stay unencrypted here.
  let unlocked = false;
  const hashPw = async (pw: string, salt: string) => {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 200_000 }, base, 256);
    return btoa(String.fromCharCode(...new Uint8Array(bits)));
  };
  const status = () => ({ hasMaster: Boolean(get<{ hash: string } | null>('master', null)), unlocked });
  const requireUnlocked = () => {
    if (!unlocked) throw new Error('Vault is locked.');
  };

  return {
    vault: {
      async status() {
        return status();
      },
      async setup(pw) {
        if (status().hasMaster) throw new Error('A master password is already set.');
        if (pw.length < 8) throw new Error('Master password must be at least 8 characters.');
        const salt = crypto.randomUUID();
        set('master', { salt, hash: await hashPw(pw, salt) });
        unlocked = true;
        return status();
      },
      async unlock(pw) {
        const m = get<{ salt: string; hash: string } | null>('master', null);
        if (!m) throw new Error('Vault is not set up.');
        if ((await hashPw(pw, m.salt)) !== m.hash) throw new Error('Incorrect master password.');
        unlocked = true;
        return status();
      },
      async lock() {
        unlocked = false;
        return status();
      },
      async list() {
        requireUnlocked();
        return get<VaultEntry[]>('vault', []);
      },
      async importMany(inputs) {
        requireUnlocked();
        const now = new Date().toISOString();
        const added: VaultEntry[] = inputs.map((i) => ({ ...i, id: crypto.randomUUID(), createdAt: now, updatedAt: now }));
        set('vault', [...get<VaultEntry[]>('vault', []), ...added]);
        return added;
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
