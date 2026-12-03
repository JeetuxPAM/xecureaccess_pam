import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownAZ, Clock, KeyRound, Layers, Plus, Search, ShieldAlert, ShieldCheck, Star, Tag } from 'lucide-react';
import type { VaultEntry, VaultEntryInput } from '../../shared/types';
import { api, isElectron } from '../api';
import { errorText, useToast } from '../components/Toast';
import EntryEditor, { emptyDraft, toDraft } from './EntryEditor';
import ItemDetail from './ItemDetail';
import { avatarColors, dateGroup, passwordStrength, reusedIds } from './util';

/** Sidebar selection: a fixed view or a tag. */
type View = { kind: 'all' } | { kind: 'favorites' } | { kind: 'health' } | { kind: 'tag'; tag: string };
type Sort = 'recent' | 'name';
type Mode = 'view' | 'edit' | 'new';

export default function PasswordManager() {
  const toast = useToast();
  const [entries, setEntries] = useState<VaultEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [encrypted, setEncrypted] = useState(true);

  const [view, setView] = useState<View>({ kind: 'all' });
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('recent');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('view');
  const [draft, setDraft] = useState<VaultEntryInput | null>(null);
  const [baseline, setBaseline] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([api.vault.list(), api.vault.isEncrypted()])
      .then(([list, enc]) => {
        setEntries(list);
        setEncrypted(enc);
      })
      .catch((e) => toast(errorText(e), 'error'))
      .finally(() => setLoading(false));
  }, [toast]);

  /* ---------- derived ---------- */
  const reused = useMemo(() => reusedIds(entries), [entries]);
  const atRisk = useCallback((e: VaultEntry) => passwordStrength(e.password) === 'weak' || reused.has(e.id), [reused]);
  const tagCounts = useMemo(() => {
    const m = new Map<string, number>();
    entries.forEach((e) => e.tags.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)));
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [entries]);
  const allTags = tagCounts.map(([t]) => t);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries
      .filter((e) => {
        if (view.kind === 'favorites') return e.pinned;
        if (view.kind === 'health') return atRisk(e);
        if (view.kind === 'tag') return e.tags.includes(view.tag);
        return true;
      })
      .filter(
        (e) =>
          !q ||
          e.title.toLowerCase().includes(q) ||
          e.username.toLowerCase().includes(q) ||
          e.tags.some((t) => t.includes(q)) ||
          e.websites.some((w) => w.toLowerCase().includes(q)),
      )
      .sort((a, b) =>
        sort === 'name'
          ? a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })
          : b.updatedAt.localeCompare(a.updatedAt),
      );
  }, [entries, view, query, sort, atRisk]);

  const groups = useMemo(() => {
    const out: { label: string; items: VaultEntry[] }[] = [];
    for (const e of visible) {
      const label = sort === 'recent' ? dateGroup(e.updatedAt) : e.title.charAt(0).toUpperCase();
      const last = out[out.length - 1];
      if (last?.label === label) last.items.push(e);
      else out.push({ label, items: [e] });
    }
    return out;
  }, [visible, sort]);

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
      const saved = await api.vault.save(draft);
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

  const isActive = (v: View) =>
    v.kind === view.kind && (v.kind !== 'tag' || (view.kind === 'tag' && view.tag === v.tag));

  const navItem = (v: View, icon: React.ReactNode, label: string, count: number, key = label) => (
    <button key={key} className={`nav-item ${isActive(v) ? 'active' : ''}`} onClick={() => setView(v)}>
      {icon}
      <span className="nav-label">{label}</span>
      <span className="nav-count">{count}</span>
    </button>
  );

  const viewTitle =
    view.kind === 'all' ? 'All items' : view.kind === 'favorites' ? 'Favorites' : view.kind === 'health' ? 'Needs attention' : `#${view.tag}`;

  return (
    <div className="pm">
      {/* ---------- Sidebar ---------- */}
      <aside className="pm-sidebar">
        <button
          className="btn btn-primary btn-block"
          onClick={() => {
            if (!confirmDiscard()) return;
            setSelectedId(null);
            startEdit(emptyDraft(), 'new');
          }}
        >
          <Plus size={16} /> New item
        </button>

        <nav className="nav-group">
          {navItem({ kind: 'all' }, <Layers size={16} />, 'All items', entries.length)}
          {navItem({ kind: 'favorites' }, <Star size={16} />, 'Favorites', entries.filter((e) => e.pinned).length)}
          {navItem({ kind: 'health' }, <ShieldAlert size={16} />, 'Needs attention', entries.filter(atRisk).length)}
        </nav>

        <div className="nav-heading">Tags</div>
        <nav className="nav-group">
          {tagCounts.length === 0 && <p className="nav-empty">Tags you add to items show up here.</p>}
          {tagCounts.map(([t, n]) => navItem({ kind: 'tag', tag: t }, <Tag size={15} />, t, n, `tag:${t}`))}
        </nav>

        <div className="pm-sidebar-foot">
          {encrypted ? (
            <span className="secure-note">
              <ShieldCheck size={14} /> Encrypted on this device
            </span>
          ) : (
            <span className="secure-note warn">
              <ShieldAlert size={14} /> {isElectron ? 'Encryption unavailable' : 'Preview mode · not encrypted'}
            </span>
          )}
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
          <button
            className="btn btn-text btn-sm"
            title="Change sort order"
            onClick={() => setSort((s) => (s === 'recent' ? 'name' : 'recent'))}
          >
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
          {groups.map((g) => (
            <div key={g.label}>
              <div className="pm-group">{g.label}</div>
              {g.items.map((e) => (
                <div
                  key={e.id}
                  role="option"
                  tabIndex={0}
                  aria-selected={e.id === selectedId}
                  className={`pm-item ${e.id === selectedId ? 'selected' : ''}`}
                  onClick={() => select(e.id)}
                  onKeyDown={(k) => k.key === 'Enter' && select(e.id)}
                >
                  <span className="avatar" style={avatarColors(e.title)}>
                    {e.title.charAt(0).toUpperCase()}
                  </span>
                  <span className="pm-item-text">
                    <span className="pm-item-title">{e.title}</span>
                    <span className="pm-item-sub">{e.username || e.websites[0] || (e.secretKey ? 'Secret key' : '—')}</span>
                  </span>
                  {atRisk(e) && <ShieldAlert size={14} className="risk" aria-label="Needs attention" />}
                  {e.pinned && <Star size={13} className="fav" aria-label="Favorite" />}
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>

      {/* ---------- Detail / editor ---------- */}
      <section className="pm-detail-pane">
        {draft ? (
          <EntryEditor
            draft={draft}
            allTags={allTags}
            saving={saving}
            onChange={setDraft}
            onSave={save}
            onCancel={() => confirmDiscard() && stopEdit()}
            onDelete={mode === 'edit' && selected ? () => void remove(selected) : undefined}
          />
        ) : selected ? (
          <ItemDetail
            entry={selected}
            reused={reused.has(selected.id)}
            onEdit={() => startEdit(toDraft(selected), 'edit')}
            onDelete={() => void remove(selected)}
            onTogglePin={() => void togglePin(selected)}
          />
        ) : (
          <div className="pm-placeholder">
            <div className="pm-placeholder-icon">
              <KeyRound size={28} strokeWidth={1.5} />
            </div>
            <h3>{entries.length === 0 ? 'Your vault is empty' : 'Select an item'}</h3>
            <p className="muted">
              {entries.length === 0
                ? 'Store passwords, API tokens and SSH keys securely on this device.'
                : 'Choose an item from the list to see its details.'}
            </p>
            {entries.length === 0 && (
              <button className="btn btn-primary" onClick={() => startEdit(emptyDraft(), 'new')}>
                <Plus size={16} /> Create your first item
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
