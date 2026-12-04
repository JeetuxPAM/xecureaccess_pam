import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownAZ, Clock, FileUp, KeyRound, Layers, Plus, Search, Star, Tag } from 'lucide-react';
import type { VaultEntry, VaultEntryInput, VaultStatus } from '../../shared/types';
import { api, isElectron } from '../api';
import { errorText, useToast } from '../components/Toast';
import EntryEditor, { emptyDraft, toDraft } from './EntryEditor';
import ImportDialog from './ImportDialog';
import ItemDetail from './ItemDetail';
import ItemIcon from './ItemIcon';
import LockScreen from './LockScreen';
import SessionTimer from './SessionTimer';

/**
 * Password Manager tab. Access requires signing in (email + password) and lasts a fixed
 * 10-minute session, enforced by the main process. When it runs out the vault locks and
 * the user must sign in again.
 */
export default function PasswordManager() {
  const toast = useToast();
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [expired, setExpired] = useState(false);

  const refresh = useCallback(
    async (afterExpiry = false) => {
      try {
        setExpired(afterExpiry);
        setStatus(await api.vault.status());
      } catch (e) {
        toast(errorText(e), 'error');
      }
    },
    [toast],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!status) return <div className="lock-screen" />;
  if (!status.unlocked || !status.expiresAt) {
    return (
      <LockScreen
        status={status}
        notice={expired ? 'Your 10-minute access time has ended. Sign in again to continue.' : undefined}
        onUnlocked={() => void refresh()}
      />
    );
  }
  return (
    <Vault
      email={status.email ?? ''}
      expiresAt={status.expiresAt}
      onExpired={() => void refresh(true)}
      onLock={async () => {
        await api.vault.lock();
        void refresh();
      }}
    />
  );
}

/** Sidebar selection: a fixed view or a tag. */
type View = { kind: 'all' } | { kind: 'favorites' } | { kind: 'tag'; tag: string };
type Sort = 'recent' | 'name';
type Mode = 'view' | 'edit' | 'new';

/** Remembers per account that the first-run screen is done, so an emptied vault shows the dashboard. */
const onboardedKey = (email: string) => `xecure:onboarded:${email.toLowerCase()}`;
const readOnboarded = (email: string) => {
  try {
    return localStorage.getItem(onboardedKey(email)) === '1';
  } catch {
    return false;
  }
};

function Vault({ email, expiresAt, onExpired, onLock }: { email: string; expiresAt: number; onExpired(): void; onLock(): void }) {
  const toast = useToast();
  const [entries, setEntries] = useState<VaultEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [onboarded, setOnboarded] = useState(() => readOnboarded(email));
  const [importing, setImporting] = useState(false);

  const [view, setView] = useState<View>({ kind: 'all' });
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('recent');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('view');
  const [draft, setDraft] = useState<VaultEntryInput | null>(null);
  const [baseline, setBaseline] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.vault
      .list()
      .then(setEntries)
      .catch((e) => toast(errorText(e), 'error'))
      .finally(() => setLoading(false));
  }, [toast]);

  // Once the vault has held an item, never show the first-run screen again for this account.
  useEffect(() => {
    if (entries.length === 0 || onboarded) return;
    setOnboarded(true);
    try {
      localStorage.setItem(onboardedKey(email), '1');
    } catch {
      /* storage unavailable: falls back to this session only */
    }
  }, [entries.length, onboarded, email]);

  /* ---------- derived ---------- */
  const tagCounts = useMemo(() => {
    const m = new Map<string, number>();
    entries.forEach((e) => e.tags.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)));
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [entries]);
  const allTags = tagCounts.map(([t]) => t);

  // A tag view whose last item was deleted falls back to All items.
  useEffect(() => {
    if (view.kind === 'tag' && !entries.some((e) => e.tags.includes(view.tag))) setView({ kind: 'all' });
  }, [entries, view]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries
      .filter((e) => (view.kind === 'favorites' ? e.pinned : view.kind === 'tag' ? e.tags.includes(view.tag) : true))
      .filter(
        (e) =>
          !q ||
          e.title.toLowerCase().includes(q) ||
          e.username.toLowerCase().includes(q) ||
          e.tags.some((t) => t.includes(q)) ||
          e.websites.some((w) => w.toLowerCase().includes(q)),
      )
      .sort((a, b) =>
        sort === 'name' ? a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) : b.updatedAt.localeCompare(a.updatedAt),
      );
  }, [entries, view, query, sort]);

  const selected = entries.find((e) => e.id === selectedId) ?? null;

  /* ---------- editing helpers ---------- */
  const dirty = draft !== null && JSON.stringify(draft) !== baseline;
  const confirmDiscard = useCallback(() => !dirty || window.confirm('You have unsaved changes. Discard them?'), [dirty]);

  const startEdit = (d: VaultEntryInput, m: Mode) => {
    setDraft(d);
    setBaseline(JSON.stringify(d));
    setMode(m);
  };
  const stopEdit = () => {
    setDraft(null);
    setBaseline('');
    setMode('view');
  };
  const newItem = () => {
    if (!confirmDiscard()) return;
    setSelectedId(null);
    startEdit(emptyDraft(), 'new');
  };

  const select = (id: string) => {
    if (id === selectedId && mode === 'view') return;
    if (!confirmDiscard()) return;
    stopEdit();
    setSelectedId(id);
  };

  const upsert = (saved: VaultEntry) =>
    setEntries((list) => (list.some((e) => e.id === saved.id) ? list.map((e) => (e.id === saved.id ? saved : e)) : [...list, saved]));

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      // Drop rows that were added but left blank (a bare "https://", an empty custom field).
      const cleaned = {
        ...draft,
        websites: draft.websites.map((w) => w.trim()).filter((w) => w && !/^https?:\/\/$/i.test(w)),
        customFields: draft.customFields.filter((f) => f.name.trim() || f.value.trim()),
      };
      const saved = await api.vault.save(cleaned);
      upsert(saved);
      setSelectedId(saved.id);
      stopEdit();
      toast(mode === 'new' ? 'Item created' : 'Item updated', 'success');
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (entry: VaultEntry) => {
    if (!window.confirm(`Delete "${entry.title}"? This cannot be undone.`)) return;
    try {
      await api.vault.remove(entry.id);
      setEntries((list) => list.filter((e) => e.id !== entry.id));
      if (selectedId === entry.id) {
        stopEdit();
        setSelectedId(null);
      }
      toast('Item deleted', 'success');
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };

  const togglePin = async (entry: VaultEntry) => {
    try {
      upsert(await api.vault.setPinned(entry.id, !entry.pinned));
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };

  const lock = () => {
    if (confirmDiscard()) onLock();
  };

  // The onboarding screen shows no timer, so watch for expiry here as well.
  useEffect(() => {
    const id = setTimeout(onExpired, Math.max(0, expiresAt - Date.now()));
    return () => clearTimeout(id);
  }, [expiresAt, onExpired]);

  const importDialog = importing && (
    <ImportDialog
      onClose={() => setImporting(false)}
      onImported={(added) => {
        setEntries((list) => [...list, ...added]);
        setImporting(false);
        setView({ kind: 'all' });
        if (added[0]) setSelectedId(added[0].id);
      }}
    />
  );

  const editor = draft && (
    <EntryEditor
      draft={draft}
      allTags={allTags}
      saving={saving}
      onChange={setDraft}
      onSave={save}
      onCancel={() => confirmDiscard() && stopEdit()}
      onDelete={mode === 'edit' && selected ? () => void remove(selected) : undefined}
    />
  );

  // New items open in a pop-up over the dashboard; editing an existing item stays in the detail pane.
  const newItemDialog = mode === 'new' && draft && (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && confirmDiscard() && stopEdit()}
      onKeyDown={(e) => e.key === 'Escape' && confirmDiscard() && stopEdit()}
    >
      <div className="card modal editor-modal" role="dialog" aria-modal="true" aria-label="New item">
        {editor}
      </div>
    </div>
  );

  /* ---------- empty vault: first-run choices ---------- */
  if (!loading && !onboarded && entries.length === 0 && (!draft || mode === 'new')) {
    return (
      <div className="vault-empty">
        <div className="vault-empty-inner">
          <div className="pm-placeholder-icon">
            <KeyRound size={26} strokeWidth={1.6} />
          </div>
          <h2>Your vault is ready</h2>
          <p className="muted">Add your first item, or bring your passwords over from another password manager.</p>
          <div className="choice-grid">
            <button className="choice-card" onClick={newItem}>
              <span className="choice-icon">
                <Plus size={20} />
              </span>
              <span className="choice-title">Add a new item</span>
              <span className="choice-text">Save a password, API token or SSH key manually.</span>
            </button>
            <button className="choice-card" onClick={() => setImporting(true)}>
              <span className="choice-icon">
                <FileUp size={20} />
              </span>
              <span className="choice-title">Import existing items</span>
              <span className="choice-text">From 1Password, Bitwarden, LastPass, Chrome and more (CSV or JSON).</span>
            </button>
          </div>
        </div>
        {importDialog}
        {newItemDialog}
      </div>
    );
  }

  const isActive = (v: View) => v.kind === view.kind && (v.kind !== 'tag' || (view.kind === 'tag' && view.tag === v.tag));

  const navItem = (v: View, icon: React.ReactNode, label: string, count: number, key = label) => (
    <button key={key} className={`nav-item ${isActive(v) ? 'active' : ''}`} onClick={() => setView(v)}>
      {icon}
      <span className="nav-label">{label}</span>
      <span className="nav-count">{count}</span>
    </button>
  );

  const viewTitle = view.kind === 'all' ? 'All items' : view.kind === 'favorites' ? 'Favorites' : `#${view.tag}`;

  return (
    <div className="pm">
      {/* ---------- Sidebar ---------- */}
      <aside className="pm-sidebar">
        <button className="btn btn-primary btn-block" onClick={newItem}>
          <Plus size={16} /> New item
        </button>
        <button className="btn btn-ghost btn-block sidebar-secondary" onClick={() => setImporting(true)}>
          <FileUp size={16} /> Import items
        </button>

        <div className="nav-heading">My Vault</div>
        <nav className="nav-group">
          {navItem({ kind: 'all' }, <Layers size={16} />, 'All items', entries.length)}
          {navItem({ kind: 'favorites' }, <Star size={16} />, 'Favorites', entries.filter((e) => e.pinned).length)}
        </nav>

        <div className="nav-heading">Tags</div>
        <nav className="nav-group">
          {tagCounts.length === 0 && <p className="nav-empty">Tags you add to items show up here.</p>}
          {tagCounts.map(([t, n]) => navItem({ kind: 'tag', tag: t }, <Tag size={15} />, t, n, `tag:${t}`))}
        </nav>

        <div className="pm-sidebar-foot">
          <SessionTimer expiresAt={expiresAt} onExpired={onExpired} onLock={lock} />
          {!isElectron && <p className="preview-note">Browser preview · data not encrypted</p>}
        </div>
      </aside>

      {/* ---------- List ---------- */}
      <section className="pm-list-pane">
        <div className="pm-search">
          <div className="input-icon">
            <Search size={15} />
            <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search items…" aria-label="Search items" />
          </div>
        </div>
        <div className="pm-list-head">
          <span className="pm-list-title">
            {viewTitle} <span className="muted">({visible.length})</span>
          </span>
          <button className="btn btn-text btn-sm" title="Change sort order" onClick={() => setSort((s) => (s === 'recent' ? 'name' : 'recent'))}>
            {sort === 'recent' ? <Clock size={14} /> : <ArrowDownAZ size={14} />}
            {sort === 'recent' ? 'Recent' : 'Name'}
          </button>
        </div>

        <div className="pm-list" role="listbox" aria-label="Vault items">
          {loading && <p className="pm-empty">Loading…</p>}
          {!loading && visible.length === 0 && (
            <div className="pm-empty">
              <KeyRound size={26} strokeWidth={1.5} />
              <p>{entries.length === 0 ? 'No items yet' : query ? 'No items match your search' : 'Nothing here'}</p>
            </div>
          )}
          {visible.length > 0 && (
            <div className="pm-list-items">
              {visible.map((e) => (
                <div
                  key={e.id}
                  role="option"
                  tabIndex={0}
                  aria-selected={e.id === selectedId}
                  className={`pm-item ${e.id === selectedId ? 'selected' : ''}`}
                  onClick={() => select(e.id)}
                  onKeyDown={(k) => k.key === 'Enter' && select(e.id)}
                >
                  <ItemIcon entry={e} />
                  <span className="pm-item-text">
                    <span className="pm-item-title">{e.title}</span>
                    <span className="pm-item-sub">{e.username || e.websites[0] || (e.secretKey ? 'Secret key' : '—')}</span>
                  </span>
                  {e.pinned && <Star size={13} className="fav" aria-label="Favorite" />}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ---------- Detail / editor ---------- */}
      <section className="pm-detail-pane">
        {draft && mode === 'edit' ? (
          editor
        ) : selected ? (
          <ItemDetail
            entry={selected}
            onEdit={() => startEdit(toDraft(selected), 'edit')}
            onDelete={() => void remove(selected)}
            onTogglePin={() => void togglePin(selected)}
          />
        ) : (
          <div className="pm-placeholder">
            <div className="pm-placeholder-icon">
              <KeyRound size={28} strokeWidth={1.5} />
            </div>
            {entries.length === 0 ? (
              <>
                <h3>Your vault is empty</h3>
                <p className="muted">Add an item or import from another password manager.</p>
                <div className="pm-placeholder-actions">
                  <button className="btn btn-primary" onClick={newItem}>
                    <Plus size={16} /> New item
                  </button>
                  <button className="btn btn-ghost" onClick={() => setImporting(true)}>
                    <FileUp size={16} /> Import
                  </button>
                </div>
              </>
            ) : (
              <>
                <h3>Select an item</h3>
                <p className="muted">Choose an item from the list to see its details.</p>
              </>
            )}
          </div>
        )}
      </section>
      {importDialog}
      {newItemDialog}
    </div>
  );
}
