import { useCallback, useEffect, useMemo, useState } from 'react';
import { KeyRound, Layers, Plus, Search, ShieldAlert, Star, Trash2 } from 'lucide-react';
import type { VaultEntry, VaultEntryInput } from '../../shared/types';
import { api, isElectron } from '../api';
import { errorText, useToast } from '../components/Toast';
import EntryEditor, { emptyDraft, toDraft } from './EntryEditor';

type View = 'pinned' | 'all';

const byPinnedThenTitle = (a: VaultEntry, b: VaultEntry) =>
  Number(b.pinned) - Number(a.pinned) || a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });

export default function PasswordManager() {
  const toast = useToast();
  const [entries, setEntries] = useState<VaultEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<View>('all');
  const [query, setQuery] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<VaultEntryInput | null>(null);
  const [baseline, setBaseline] = useState('');
  const [saving, setSaving] = useState(false);
  const [encrypted, setEncrypted] = useState(true);

  useEffect(() => {
    Promise.all([api.vault.list(), api.vault.isEncrypted()])
      .then(([list, enc]) => {
        setEntries(list);
        setEncrypted(enc);
      })
      .catch((e) => toast(errorText(e), 'error'))
      .finally(() => setLoading(false));
  }, [toast]);

  const dirty = draft !== null && JSON.stringify(draft) !== baseline;

  /** Ask before discarding unsaved edits. Returns true when it is OK to proceed. */
  const confirmDiscard = useCallback(
    () => !dirty || window.confirm('You have unsaved changes. Discard them?'),
    [dirty],
  );

  const openDraft = (d: VaultEntryInput | null, id: string | null) => {
    setDraft(d);
    setBaseline(d ? JSON.stringify(d) : '');
    setSelectedId(id);
  };

  const allTags = useMemo(() => [...new Set(entries.flatMap((e) => e.tags))].sort(), [entries]);
  const pinnedCount = entries.filter((e) => e.pinned).length;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries
      .filter((e) => (view === 'pinned' ? e.pinned : true))
      .filter((e) => (tagFilter ? e.tags.includes(tagFilter) : true))
      .filter(
        (e) =>
          !q ||
          e.title.toLowerCase().includes(q) ||
          e.username.toLowerCase().includes(q) ||
          e.tags.some((t) => t.includes(q)) ||
          e.websites.some((w) => w.toLowerCase().includes(q)),
      )
      .sort(byPinnedThenTitle);
  }, [entries, view, tagFilter, query]);

  const upsert = (saved: VaultEntry) =>
    setEntries((list) => (list.some((e) => e.id === saved.id) ? list.map((e) => (e.id === saved.id ? saved : e)) : [...list, saved]));

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const saved = await api.vault.save(draft);
      upsert(saved);
      openDraft(toDraft(saved), saved.id);
      toast(draft.id ? 'Item updated' : 'Item saved', 'success');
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
      if (selectedId === entry.id) openDraft(null, null);
      toast('Item deleted', 'success');
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };

  const togglePin = async (entry: VaultEntry) => {
    try {
      const saved = await api.vault.setPinned(entry.id, !entry.pinned);
      upsert(saved);
      // Keep an open editor for this entry in sync without marking it dirty.
      if (selectedId === entry.id && draft) {
        const next = { ...draft, pinned: saved.pinned };
        setDraft(next);
        setBaseline(JSON.stringify({ ...JSON.parse(baseline), pinned: saved.pinned }));
      }
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };

  const selected = entries.find((e) => e.id === selectedId);

  return (
    <div className="page pm-page">
      <div className="pm-header">
        <h1 className="page-title">Password Manager</h1>
        <button
          className="btn btn-primary"
          onClick={() => {
            if (confirmDiscard()) openDraft(emptyDraft(), null);
          }}
        >
          <Plus size={16} /> New item
        </button>
      </div>

      {!encrypted && (
        <div className="alert alert-amber">
          <ShieldAlert size={16} />
          {isElectron
            ? 'OS-level encryption is unavailable on this device. Items cannot be saved securely.'
            : 'Browser preview mode: items are kept in this browser’s local storage, unencrypted. Use the desktop app for real secrets.'}
        </div>
      )}

      <div className={`pm-layout ${draft ? 'with-editor' : ''}`}>
        <aside className="pm-nav">
          <button className={`pm-nav-item ${view === 'pinned' ? 'active' : ''}`} onClick={() => setView('pinned')}>
            <Star size={16} /> <span>Pinned / Favourites</span> <span className="count">{pinnedCount}</span>
          </button>
          <button className={`pm-nav-item ${view === 'all' ? 'active' : ''}`} onClick={() => setView('all')}>
            <Layers size={16} /> <span>All items</span> <span className="count">{entries.length}</span>
          </button>
        </aside>

        <section className="pm-list-wrap card">
          <div className="pm-toolbar">
            <div className="input-icon grow">
              <Search size={14} />
              <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search title, username, tag or website" aria-label="Search" />
            </div>
            <select className="input select" value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} aria-label="Filter by tag">
              <option value="">All tags</option>
              {allTags.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>

          <ul className="pm-list" role="listbox" aria-label="Vault items">
            {loading && <li className="pm-empty">Loading…</li>}
            {!loading && visible.length === 0 && (
              <li className="pm-empty">
                <KeyRound size={28} strokeWidth={1.4} />
                {entries.length === 0 ? (
                  <>
                    <p>Your vault is empty.</p>
                    <button className="btn btn-ghost" onClick={() => openDraft(emptyDraft(), null)}>
                      <Plus size={16} /> Add your first item
                    </button>
                  </>
                ) : (
                  <p>No items match.</p>
                )}
              </li>
            )}
            {visible.map((e) => (
              <li
                key={e.id}
                role="option"
                aria-selected={e.id === selectedId}
                className={`pm-row ${e.id === selectedId ? 'selected' : ''}`}
                tabIndex={0}
                onClick={() => {
                  if (e.id !== selectedId && confirmDiscard()) openDraft(toDraft(e), e.id);
                }}
                onKeyDown={(k) => {
                  if (k.key === 'Enter' && e.id !== selectedId && confirmDiscard()) openDraft(toDraft(e), e.id);
                }}
              >
                <button
                  className={`icon-btn star ${e.pinned ? 'on' : ''}`}
                  title={e.pinned ? 'Unpin' : 'Pin'}
                  aria-label={e.pinned ? `Unpin ${e.title}` : `Pin ${e.title}`}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    void togglePin(e);
                  }}
                >
                  <Star size={15} />
                </button>
                <div className="pm-row-main">
                  <span className="pm-row-title">{e.title}</span>
                  {e.username && <span className="muted small">{e.username}</span>}
                </div>
                <div className="pm-row-tags">
                  {e.tags.map((t) => (
                    <span key={t} className="chip small">{t}</span>
                  ))}
                </div>
                <button
                  className="btn btn-danger-ghost"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    void remove(e);
                  }}
                >
                  <Trash2 size={14} /> Delete
                </button>
              </li>
            ))}
          </ul>
        </section>

        {draft && (
          <section className="pm-editor card">
            <EntryEditor
              draft={draft}
              allTags={allTags}
              saving={saving}
              onChange={setDraft}
              onSave={save}
              onCancel={() => {
                if (confirmDiscard()) openDraft(null, null);
              }}
              onDelete={selected ? () => void remove(selected) : undefined}
            />
          </section>
        )}
      </div>
    </div>
  );
}
