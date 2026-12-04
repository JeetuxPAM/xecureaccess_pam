import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownAZ, Clock, FileUp, KeyRound, Layers, ListChecks, Plus, Search, Star, TagIcon, Trash2, X } from 'lucide-react';
import type { SavedTags, VaultEntry, VaultEntryInput, VaultStatus } from '../../shared/types';
import { api, isElectron } from '../api';
import { errorText, useToast } from '../components/Toast';
import EntryEditor, { emptyDraft, toDraft } from './EntryEditor';
import ImportDialog from './ImportDialog';
import ItemDetail from './ItemDetail';
import ItemIcon from './ItemIcon';
import { colorOf } from './tags';
import LockScreen from './LockScreen';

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
      expiresAt={status.expiresAt}
      onExpired={() => void refresh(true)}
    />
  );
}

/** Sidebar selection: a fixed view or a tag. */
type View = { kind: 'all' } | { kind: 'favorites' } | { kind: 'tag'; tag: string };
type Sort = 'recent' | 'name';
type Mode = 'view' | 'edit' | 'new';

function Vault({ expiresAt, onExpired }: { expiresAt: number; onExpired(): void }) {
  const toast = useToast();
  const [entries, setEntries] = useState<VaultEntry[]>([]);
  /** Tags saved in the vault with their colors. They stay when no item uses them, until deleted from the sidebar. */
  const [savedTags, setSavedTags] = useState<SavedTags>({});
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);

  const [view, setView] = useState<View>({ kind: 'all' });
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('recent');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [deletingTag, setDeletingTag] = useState<string | null>(null);
  const [tagBusy, setTagBusy] = useState(false);
  const [mode, setMode] = useState<Mode>('view');
  const [draft, setDraft] = useState<VaultEntryInput | null>(null);
  const [baseline, setBaseline] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([api.vault.list(), api.vault.tags()])
      .then(([list, tags]) => {
        setEntries(list);
        setSavedTags(tags);
      })
      .catch((e) => toast(errorText(e), 'error'))
      .finally(() => setLoading(false));
  }, [toast]);

  const reloadTags = () =>
    api.vault
      .tags()
      .then(setSavedTags)
      .catch((e) => toast(errorText(e), 'error'));

  /* ---------- derived ---------- */
  const tagCounts = useMemo(() => {
    const m = new Map<string, number>(Object.keys(savedTags).map((t) => [t, 0]));
    entries.forEach((e) => e.tags.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)));
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [entries, savedTags]);
  const tagColorMap = savedTags;

  // A tag view whose tag was deleted falls back to All items. A tag with no items keeps its (empty) view.
  useEffect(() => {
    if (view.kind === 'tag' && !tagCounts.some(([t]) => t === view.tag)) setView({ kind: 'all' });
  }, [tagCounts, view]);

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
        tags: [...new Set(draft.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))],
      };
      cleaned.tagColors = Object.fromEntries(cleaned.tags.map((t) => [t, draft.tagColors?.[t] ?? colorOf(tagColorMap, t)]));
      const saved = await api.vault.save(cleaned);
      upsert(saved);
      setSavedTags((prev) => ({ ...prev, ...saved.tagColors }));
      setSelectedId(saved.id);
      stopEdit();
      toast(mode === 'new' ? 'Item created' : 'Item updated', 'success');
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  /* ---------- multi-select ---------- */
  const pickedItems = visible.filter((e) => picked.has(e.id));
  const allPicked = visible.length > 0 && pickedItems.length === visible.length;
  const startPicking = () => {
    if (!confirmDiscard()) return;
    stopEdit();
    setPicked(new Set());
    setPicking(true);
  };
  const stopPicking = () => {
    setPicking(false);
    setPicked(new Set());
  };
  const togglePick = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const bulkPin = async () => {
    const pin = !pickedItems.every((e) => e.pinned);
    try {
      for (const e of pickedItems) if (e.pinned !== pin) upsert(await api.vault.setPinned(e.id, pin));
      toast(pin ? 'Added to favorites' : 'Removed from favorites', 'success');
    } catch (err) {
      toast(errorText(err), 'error');
    }
  };

  const bulkDelete = async () => {
    const n = pickedItems.length;
    const label = `${n} item${n === 1 ? '' : 's'}`;
    if (!window.confirm(`Delete ${label}? This cannot be undone.`)) return;
    const removed = new Set<string>();
    try {
      for (const e of pickedItems) {
        await api.vault.remove(e.id);
        removed.add(e.id);
      }
      toast(`Deleted ${label}`, 'success');
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setEntries((list) => list.filter((e) => !removed.has(e.id)));
      if (selectedId && removed.has(selectedId)) setSelectedId(null);
      stopPicking();
    }
  };

  /** Delete a tag from the vault and remove it from every item that has it. The items themselves stay. */
  const deleteTag = async (tag: string) => {
    setTagBusy(true);
    try {
      setEntries(await api.vault.deleteTag(tag));
      setSavedTags((prev) => Object.fromEntries(Object.entries(prev).filter(([t]) => t !== tag)));
      toast(`Tag "${tag}" deleted`, 'success');
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setTagBusy(false);
      setDeletingTag(null);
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


  // The session still ends after 10 minutes; warn a minute before and return to sign-in when it does.
  useEffect(() => {
    const left = expiresAt - Date.now();
    const warn = setTimeout(() => toast('Your access ends in 1 minute. Save any changes.', 'info'), Math.max(0, left - 60_000));
    const end = setTimeout(onExpired, Math.max(0, left));
    return () => {
      clearTimeout(warn);
      clearTimeout(end);
    };
  }, [expiresAt, onExpired, toast]);

  const importDialog = importing && (
    <ImportDialog
      onClose={() => setImporting(false)}
      onImported={(added) => {
        setEntries((list) => [...list, ...added]);
        void reloadTags();
        setImporting(false);
        setView({ kind: 'all' });
        if (added[0]) setSelectedId(added[0].id);
      }}
    />
  );

  const editor = draft && (
    <EntryEditor
      draft={draft}
      tagColors={tagColorMap}
      saving={saving}
      onChange={setDraft}
      onSave={save}
      onCancel={() => confirmDiscard() && stopEdit()}
      onDelete={mode === 'edit' && selected ? () => void remove(selected) : undefined}
    />
  );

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
          {tagCounts.map(([t, n]) => (
            <div className="nav-row" key={`tag:${t}`}>
              {navItem({ kind: 'tag', tag: t }, <span className={`tag-dot tc-${colorOf(tagColorMap, t)}`} aria-hidden />, t, n)}
              <button type="button" className="nav-del" title={`Delete tag ${t}`} aria-label={`Delete tag ${t}`} onClick={() => setDeletingTag(t)}>
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </nav>

        <div className="pm-sidebar-foot">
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
        {picking ? (
          <div className="pm-list-head picking">
            <div className="pick-left">
              <button className="icon-btn" title="Done" aria-label="Exit selection" onClick={stopPicking}>
                <X size={15} />
              </button>
              <span className="pick-count">{pickedItems.length} selected</span>
            </div>
            <div className="pick-actions">
              <button
                className="icon-btn"
                title={pickedItems.length && pickedItems.every((e) => e.pinned) ? 'Remove from favorites' : 'Add to favorites'}
                aria-label="Favorite selected"
                disabled={!pickedItems.length}
                onClick={() => void bulkPin()}
              >
                <Star size={15} />
              </button>
              <button className="icon-btn danger" title="Delete selected" aria-label="Delete selected" disabled={!pickedItems.length} onClick={() => void bulkDelete()}>
                <Trash2 size={15} />
              </button>
              <input
                type="checkbox"
                className="pick-box pick-all"
                title={allPicked ? 'Clear selection' : 'Select all'}
                checked={allPicked}
                ref={(el) => {
                  if (el) el.indeterminate = pickedItems.length > 0 && !allPicked;
                }}
                onChange={() => setPicked(allPicked ? new Set() : new Set(visible.map((e) => e.id)))}
                aria-label="Select all"
              />
            </div>
          </div>
        ) : (
          <div className="pm-list-head">
            <span className="pm-list-title">
              {viewTitle} <span className="muted">({visible.length})</span>
            </span>
            <div className="pm-list-tools">
              <button className="btn btn-text btn-sm" title="Select multiple items" onClick={startPicking} disabled={!visible.length}>
                <ListChecks size={14} /> Select
              </button>
              <button className="btn btn-text btn-sm" title="Change sort order" onClick={() => setSort((s) => (s === 'recent' ? 'name' : 'recent'))}>
                {sort === 'recent' ? <Clock size={14} /> : <ArrowDownAZ size={14} />}
                {sort === 'recent' ? 'Recent' : 'Name'}
              </button>
            </div>
          </div>
        )}

        <div className="pm-list" role="listbox" aria-label="Vault items" aria-multiselectable={picking || undefined}>
          {loading && <p className="pm-empty">Loading…</p>}
          {!loading && visible.length === 0 && (
            <div className="pm-empty">
              <KeyRound size={26} strokeWidth={1.5} />
              <p>{entries.length === 0 ? 'No items yet' : query ? 'No items match your search' : 'Nothing here'}</p>
            </div>
          )}
          {visible.length > 0 && (
            <div className="pm-list-items">
              {visible.map((e) => {
                const isPicked = picked.has(e.id);
                const open = () => (picking ? togglePick(e.id) : select(e.id));
                return (
                  <div
                    key={e.id}
                    role="option"
                    tabIndex={0}
                    aria-selected={picking ? isPicked : e.id === selectedId}
                    className={`pm-item ${!picking && e.id === selectedId ? 'selected' : ''} ${isPicked ? 'picked' : ''}`}
                    onClick={open}
                    onKeyDown={(k) => {
                      if (k.key === 'Enter' || (picking && k.key === ' ')) {
                        k.preventDefault();
                        open();
                      }
                    }}
                  >
                    <ItemIcon entry={e} />
                    <span className="pm-item-text">
                      <span className="pm-item-title">{e.title}</span>
                      {e.tags.length > 0 && (
                        <span className="pm-item-tags">
                          {e.tags.slice(0, 3).map((t) => (
                            <span key={t} className={`tag-chip sm tc-${colorOf(tagColorMap, t)}`}>{t}</span>
                          ))}
                          {e.tags.length > 3 && <span className="pm-item-more">+{e.tags.length - 3}</span>}
                        </span>
                      )}
                    </span>
                    {e.pinned && <Star size={13} className="fav" aria-label="Favorite" />}
                    {picking && <input type="checkbox" className="pick-box" checked={isPicked} readOnly tabIndex={-1} aria-hidden />}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* ---------- Detail / editor ---------- */}
      <section className="pm-detail-pane">
        {draft ? (
          editor
        ) : selected ? (
          <ItemDetail
            entry={selected}
            onEdit={() => {
              // Start from each tag's current color in the vault (the most recently saved item sets it).
              const d = toDraft(selected);
              d.tagColors = Object.fromEntries(d.tags.map((t) => [t, colorOf(tagColorMap, t)]));
              startEdit(d, 'edit');
            }}
            tagColors={tagColorMap}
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
      {deletingTag && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !tagBusy && setDeletingTag(null)}
          onKeyDown={(e) => e.key === 'Escape' && !tagBusy && setDeletingTag(null)}
        >
          <div className="card modal tag-del-modal" role="alertdialog" aria-modal="true" aria-labelledby="tag-del-title" aria-describedby="tag-del-text">
            <button type="button" className="icon-btn tag-del-close" title="Close" aria-label="Close" onClick={() => setDeletingTag(null)} disabled={tagBusy}>
              <X size={16} />
            </button>
            <div className="tag-del-icon" aria-hidden>
              <TagIcon size={18} />
            </div>
            <h3 id="tag-del-title">Delete tag "{deletingTag}"?</h3>
            <p id="tag-del-text" className="muted">
              {(() => {
                const n = entries.filter((e) => e.tags.includes(deletingTag)).length;
                return n === 0
                  ? 'No items use this tag. It will be removed from your tag list.'
                  : `This tag will be removed from ${n} item${n === 1 ? '' : 's'}. The items themselves won't be deleted.`;
              })()}
            </p>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setDeletingTag(null)} disabled={tagBusy} autoFocus>
                Cancel
              </button>
              <button type="button" className="btn btn-danger" onClick={() => void deleteTag(deletingTag)} disabled={tagBusy}>
                {tagBusy ? 'Deleting…' : 'Delete tag'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
