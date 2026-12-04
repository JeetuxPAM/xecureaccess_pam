import { defaultTagColor, type ProtocolConfig, type SavedTags, type VaultEntry, type XecureApi } from '../shared/types';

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

  // Preview-only account check (PBKDF2 hashes in localStorage). Items themselves stay unencrypted here.
  interface Account {
    email: string;
    salt: string;
    hash: string;
    recoverySalt: string;
    recoveryHash: string;
  }
  let unlocked = false;
  // Each email gets its own vault in the preview, so a new user starts empty.
  let currentEmail = '';
  const vaultKey = () => `vault:${currentEmail}`;
  const tagsKey = () => `tags:${currentEmail}`;
  /** Add an item's tags to the saved tags; a color set on the item wins. */
  const rememberTags = (tags: SavedTags, e: Pick<VaultEntry, 'tags' | 'tagColors'>) =>
    e.tags.forEach((t) => (tags[t] = e.tagColors?.[t] ?? (Object.prototype.hasOwnProperty.call(tags, t) ? tags[t] : defaultTagColor(t))));
  /** Saved tags; a vault from before they were stored starts with the tags its items use. */
  const savedTags = (): SavedTags => {
    const stored = get<SavedTags | null>(tagsKey(), null);
    if (stored) return stored;
    const tags: SavedTags = {};
    [...get<VaultEntry[]>(vaultKey(), [])].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)).forEach((e) => rememberTags(tags, e));
    return tags;
  };
  let expiresAt: number | undefined;
  const SESSION_MS = 10 * 60 * 1000;
  const startSession = () => {
    unlocked = true;
    expiresAt = Date.now() + SESSION_MS;
  };
  const checkExpiry = () => {
    if (unlocked && expiresAt && Date.now() >= expiresAt) {
      unlocked = false;
      expiresAt = undefined;
    }
  };
  const hashPw = async (pw: string, salt: string) => {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 200_000 }, base, 256);
    return btoa(String.fromCharCode(...new Uint8Array(bits)));
  };
  const account = () => get<Account | null>('account', null);
  const status = () => {
    const a = account();
    checkExpiry();
    // Preview/demo: always show the sign-in screen; any email + password gets in.
    return { hasAccount: true, email: currentEmail || get<string | undefined>('lastEmail', undefined) || a?.email, unlocked, expiresAt: unlocked ? expiresAt : undefined };
  };
  const requireUnlocked = () => {
    checkExpiry();
    if (!unlocked) throw new Error('Vault is locked.');
  };
  const normEmail = (e: string) => e.trim().toLowerCase();
  const normKey = (k: string) => k.toUpperCase().replace(/[\s-]/g, '');
  const checkNew = (email: string, pw: string) => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
    if (pw.length < 8) throw new Error('Password must be at least 8 characters.');
  };
  const newRecoveryKey = () => {
    const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    const chars = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => alphabet[b & 31]).join('');
    return chars.match(/.{4}/g)!.join('-');
  };

  return {
    vault: {
      async status() {
        return status();
      },
      async setup(rawEmail, pw) {
        const email = normEmail(rawEmail);
        checkNew(email, pw);
        if (account()) throw new Error('An account already exists on this device. Sign in instead.');
        const recoveryKey = newRecoveryKey();
        const salt = crypto.randomUUID();
        const recoverySalt = crypto.randomUUID();
        set('account', { email, salt, hash: await hashPw(pw, salt), recoverySalt, recoveryHash: await hashPw(normKey(recoveryKey), recoverySalt) });
        startSession();
        return { status: status(), recoveryKey };
      },
      async unlock(rawEmail, pw) {
        // Preview/demo sign-in: any email and any non-empty password are accepted.
        if (!normEmail(rawEmail) || !pw) throw new Error('Enter your email and password.');
        set('lastEmail', normEmail(rawEmail));
        currentEmail = normEmail(rawEmail);
        startSession();
        return { status: status() };
      },
      async recover(rawEmail, key, pw) {
        const a = account();
        if (!a) throw new Error('Vault is not set up.');
        const email = normEmail(rawEmail);
        checkNew(email, pw);
        if (email !== a.email || (await hashPw(normKey(key), a.recoverySalt)) !== a.recoveryHash) {
          throw new Error('Incorrect email or recovery key.');
        }
        const salt = crypto.randomUUID();
        set('account', { ...a, salt, hash: await hashPw(pw, salt) });
        startSession();
        return { status: status() };
      },
      async lock() {
        unlocked = false;
        expiresAt = undefined;
        return status();
      },
      async list() {
        requireUnlocked();
        return get<VaultEntry[]>(vaultKey(), []);
      },
      async importMany(inputs) {
        requireUnlocked();
        const now = new Date().toISOString();
        const added: VaultEntry[] = inputs.map((i) => ({ ...i, id: crypto.randomUUID(), createdAt: now, updatedAt: now }));
        const tags = savedTags();
        added.forEach((e) => rememberTags(tags, { tags: e.tags, tagColors: Object.fromEntries(Object.entries(e.tagColors ?? {}).filter(([t]) => !(t in tags))) }));
        set(vaultKey(), [...get<VaultEntry[]>(vaultKey(), []), ...added]);
        set(tagsKey(), tags);
        return added;
      },
      async save(input) {
        if (!input.title.trim()) throw new Error('Title is required.');
        const all = get<VaultEntry[]>(vaultKey(), []);
        const now = new Date().toISOString();
        const existing = all.find((e) => e.id === input.id);
        const saved: VaultEntry = existing
          ? { ...existing, ...input, id: existing.id, updatedAt: now }
          : { ...input, id: crypto.randomUUID(), createdAt: now, updatedAt: now };
        const tags = savedTags();
        rememberTags(tags, saved);
        set(vaultKey(), existing ? all.map((e) => (e.id === saved.id ? saved : e)) : [...all, saved]);
        set(tagsKey(), tags);
        return saved;
      },
      async remove(id) {
        set(tagsKey(), savedTags()); // the item's tags stay
        set(vaultKey(), get<VaultEntry[]>(vaultKey(), []).filter((e) => e.id !== id));
      },
      async tags() {
        requireUnlocked();
        return savedTags();
      },
      async deleteTag(raw) {
        requireUnlocked();
        const tag = raw.trim().toLowerCase();
        const tags = savedTags();
        delete tags[tag];
        const all = get<VaultEntry[]>(vaultKey(), []).map((e) => {
          if (!e.tags.includes(tag)) return e;
          const tagColors = { ...e.tagColors };
          delete tagColors[tag];
          return { ...e, tags: e.tags.filter((t) => t !== tag), tagColors };
        });
        set(vaultKey(), all);
        set(tagsKey(), tags);
        return all;
      },
      async setPinned(id, pinned) {
        const all = get<VaultEntry[]>(vaultKey(), []);
        const e = all.find((x) => x.id === id);
        if (!e) throw new Error('Entry not found.');
        e.pinned = pinned;
        set(vaultKey(), all);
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
        let url: URL;
        try {
          url = new URL(serverUrl.trim());
        } catch {
          throw new Error('Enter a valid PAM server URL.');
        }
        if (url.protocol !== 'https:') throw new Error('PAM server URL must use https://');
        if (!secretKey.trim()) throw new Error('Secret key is required.');
        const d = { serverUrl: url.origin, registered: true, registeredAt: new Date().toISOString() };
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
