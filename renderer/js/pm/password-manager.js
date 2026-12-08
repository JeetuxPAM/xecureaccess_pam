import { api, isElectron } from '../api.js';
import { errorText, h, icon, mount, onEscape, plural, toast } from '../dom.js';
import { createEntryEditor, emptyDraft, toDraft } from './entry-editor.js';
import { openImportDialog } from './import-dialog.js';
import { itemDetail, itemIcon } from './item-detail.js';
import { renderLockScreen } from './lock-screen.js';
import { colorOf } from './tags.js';

/**
 * Password Manager tab. Access requires signing in (email + password) and lasts a fixed
 * 10-minute session, enforced by the main process. When it runs out the vault locks and
 * the user must sign in again.
 */
export function renderPasswordManager(root) {
  let disposed = false;
  let disposeView = null;

  async function refresh(afterExpiry = false) {
    let status;
    try {
      status = await api.vault.status();
    } catch (e) {
      toast(errorText(e), 'error');
      return;
    }
    if (disposed) return;
    disposeView?.();
    disposeView = null;
    root.replaceChildren();
    if (!status.unlocked || !status.expiresAt) {
      renderLockScreen(root, {
        status,
        notice: afterExpiry ? 'Your 10-minute access time has ended. Sign in again to continue.' : undefined,
        onUnlocked: () => void refresh(),
      });
    } else {
      disposeView = renderVault(root, { expiresAt: status.expiresAt, onExpired: () => void refresh(true) });
    }
  }

  root.append(h('div', { class: 'lock-screen' }));
  void refresh();
  return () => {
    disposed = true;
    disposeView?.();
  };
}

/**
 * The unlocked vault: sidebar (views and tags), item list, and the detail / editor pane.
 * Returns a cleanup function.
 */
function renderVault(root, { expiresAt, onExpired }) {
  /* ---------- state ---------- */
  let entries = [];
  /** Tags saved in the vault with their colors. They stay when no item uses them, until deleted from the sidebar. */
  let savedTags = {};
  let loading = true;
  /** Sidebar selection: { kind: 'all' } | { kind: 'favorites' } | { kind: 'tag', tag } */
  let view = { kind: 'all' };
  let query = '';
  let sort = 'recent'; // 'recent' | 'name'
  let selectedId = null;
  let picking = false;
  let picked = new Set();
  let mode = 'view'; // 'view' | 'edit' | 'new'
  let draft = null;
  let baseline = '';
  let editor = null;
  let closeImport = null;
  let closeTagDialog = null;

  /* ---------- skeleton ---------- */
  const sidebar = h('aside', { class: 'pm-sidebar' });
  const search = h('input', {
    class: 'input',
    placeholder: 'Search items…',
    'aria-label': 'Search items',
    onInput: (e) => {
      query = e.target.value;
      renderListHead();
      renderList();
    },
  });
  let listHead = h('div');
  const list = h('div', { class: 'pm-list', role: 'listbox', 'aria-label': 'Vault items' });
  const detailPane = h('section', { class: 'pm-detail-pane' });
  const pm = h(
    'div',
    { class: 'pm' },
    sidebar,
    h('section', { class: 'pm-list-pane' }, h('div', { class: 'pm-search' }, h('div', { class: 'input-icon' }, icon('search', 15), search)), listHead, list),
    detailPane,
  );
  root.append(pm);

  /* ---------- derived ---------- */
  const tagColorMap = () => savedTags;

  function tagCounts() {
    const m = new Map(Object.keys(savedTags).map((t) => [t, 0]));
    entries.forEach((e) => e.tags.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)));
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }

  function visible() {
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
      .sort((a, b) => (sort === 'name' ? a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) : b.updatedAt.localeCompare(a.updatedAt)));
  }

  const selected = () => entries.find((e) => e.id === selectedId) ?? null;
  const pickedItems = () => visible().filter((e) => picked.has(e.id));

  /* ---------- rendering ---------- */

  /** Re-render everything except an open editor (re-rendering it would lose what's being typed). */
  function render() {
    // A tag view whose tag was deleted falls back to All items. A tag with no items keeps its (empty) view.
    if (view.kind === 'tag' && !tagCounts().some(([t]) => t === view.tag)) view = { kind: 'all' };
    renderSidebar();
    renderListHead();
    renderList();
    if (!draft) renderDetail();
  }

  const isActive = (v) => v.kind === view.kind && (v.kind !== 'tag' || (view.kind === 'tag' && view.tag === v.tag));

  function navItem(v, iconEl, label, count) {
    return h(
      'button',
      {
        type: 'button',
        class: ['nav-item', isActive(v) && 'active'],
        onClick: () => {
          view = v;
          render();
        },
      },
      iconEl,
      h('span', { class: 'nav-label' }, label),
      h('span', { class: 'nav-count' }, count),
    );
  }

  function renderSidebar() {
    const counts = tagCounts();
    mount(
      sidebar,
      h('button', { type: 'button', class: 'btn btn-primary btn-block', onClick: newItem }, icon('plus', 16), ' New item'),
      h('button', { type: 'button', class: 'btn btn-ghost btn-block sidebar-secondary', onClick: openImport }, icon('file-up', 16), ' Import items'),
      h('div', { class: 'nav-heading' }, 'My Vault'),
      h(
        'nav',
        { class: 'nav-group' },
        navItem({ kind: 'all' }, icon('layers', 16), 'All items', entries.length),
        navItem({ kind: 'favorites' }, icon('star', 16), 'Favorites', entries.filter((e) => e.pinned).length),
      ),
      h('div', { class: 'nav-heading' }, 'Tags'),
      h(
        'nav',
        { class: 'nav-group' },
        counts.length === 0 && h('p', { class: 'nav-empty' }, 'Tags you add to items show up here.'),
        counts.map(([t, n]) =>
          h(
            'div',
            { class: 'nav-row' },
            navItem({ kind: 'tag', tag: t }, h('span', { class: `tag-dot tc-${colorOf(tagColorMap(), t)}`, 'aria-hidden': 'true' }), t, n),
            h('button', { type: 'button', class: 'nav-del', title: `Delete tag ${t}`, 'aria-label': `Delete tag ${t}`, onClick: () => openTagDialog(t) }, icon('trash-2', 13)),
          ),
        ),
      ),
      h('div', { class: 'pm-sidebar-foot' }, !isElectron && h('p', { class: 'preview-note' }, 'Browser preview · data not encrypted')),
    );
  }

  function renderListHead() {
    const items = visible();
    let next;
    if (picking) {
      const chosen = pickedItems();
      const allPicked = items.length > 0 && chosen.length === items.length;
      const allBox = h('input', {
        type: 'checkbox',
        class: 'pick-box pick-all',
        title: allPicked ? 'Clear selection' : 'Select all',
        'aria-label': 'Select all',
        checked: allPicked,
        indeterminate: chosen.length > 0 && !allPicked,
        onChange: () => {
          picked = allPicked ? new Set() : new Set(items.map((e) => e.id));
          renderListHead();
          renderList();
        },
      });
      const allFav = chosen.length > 0 && chosen.every((e) => e.pinned);
      next = h(
        'div',
        { class: 'pm-list-head picking' },
        h(
          'div',
          { class: 'pick-left' },
          h('button', { type: 'button', class: 'icon-btn', title: 'Done', 'aria-label': 'Exit selection', onClick: stopPicking }, icon('x', 15)),
          h('span', { class: 'pick-count' }, `${chosen.length} selected`),
        ),
        h(
          'div',
          { class: 'pick-actions' },
          h(
            'button',
            { type: 'button', class: 'icon-btn', title: allFav ? 'Remove from favorites' : 'Add to favorites', 'aria-label': 'Favorite selected', disabled: !chosen.length, onClick: () => void bulkPin() },
            icon('star', 15),
          ),
          h(
            'button',
            { type: 'button', class: 'icon-btn danger', title: 'Delete selected', 'aria-label': 'Delete selected', disabled: !chosen.length, onClick: () => void bulkDelete() },
            icon('trash-2', 15),
          ),
          allBox,
        ),
      );
    } else {
      const viewTitle = view.kind === 'all' ? 'All items' : view.kind === 'favorites' ? 'Favorites' : `#${view.tag}`;
      next = h(
        'div',
        { class: 'pm-list-head' },
        h('span', { class: 'pm-list-title' }, `${viewTitle} `, h('span', { class: 'muted' }, `(${items.length})`)),
        h(
          'div',
          { class: 'pm-list-tools' },
          h('button', { type: 'button', class: 'btn btn-text btn-sm', title: 'Select multiple items', onClick: startPicking, disabled: !items.length }, icon('list-checks', 14), ' Select'),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-text btn-sm',
              title: 'Change sort order',
              onClick: () => {
                sort = sort === 'recent' ? 'name' : 'recent';
                renderListHead();
                renderList();
              },
            },
            icon(sort === 'recent' ? 'clock' : 'arrow-down-a-z', 14),
            sort === 'recent' ? 'Recent' : 'Name',
          ),
        ),
      );
    }
    listHead.replaceWith(next);
    listHead = next;
  }

  function renderList() {
    // Keep keyboard focus on the same item across re-renders.
    const focusedId = list.contains(document.activeElement) ? document.activeElement.dataset.id : undefined;
    const items = visible();
    if (picking) list.setAttribute('aria-multiselectable', 'true');
    else list.removeAttribute('aria-multiselectable');

    let content;
    if (loading) content = h('p', { class: 'pm-empty' }, 'Loading…');
    else if (items.length === 0)
      content = h(
        'div',
        { class: 'pm-empty' },
        icon('key-round', 26, { strokeWidth: 1.5 }),
        h('p', {}, entries.length === 0 ? 'No items yet' : query ? 'No items match your search' : 'Nothing here'),
      );
    else
      content = h(
        'div',
        { class: 'pm-list-items' },
        items.map((e) => {
          const isPicked = picked.has(e.id);
          const open = () => (picking ? togglePick(e.id) : select(e.id));
          return h(
            'div',
            {
              role: 'option',
              tabindex: 0,
              'data-id': e.id,
              'aria-selected': String(picking ? isPicked : e.id === selectedId),
              class: ['pm-item', !picking && e.id === selectedId && 'selected', isPicked && 'picked'],
              onClick: open,
              onKeydown: (k) => {
                if (k.key === 'Enter' || (picking && k.key === ' ')) {
                  k.preventDefault();
                  open();
                }
              },
            },
            itemIcon(e),
            h(
              'span',
              { class: 'pm-item-text' },
              h('span', { class: 'pm-item-title' }, e.title),
              e.tags.length > 0 &&
                h(
                  'span',
                  { class: 'pm-item-tags' },
                  e.tags.slice(0, 3).map((t) => h('span', { class: `tag-chip sm tc-${colorOf(tagColorMap(), t)}` }, t)),
                  e.tags.length > 3 && h('span', { class: 'pm-item-more' }, `+${e.tags.length - 3}`),
                ),
            ),
            e.pinned && icon('star', 13, { className: 'fav', label: 'Favorite' }),
            picking && h('input', { type: 'checkbox', class: 'pick-box', checked: isPicked, readOnly: true, tabindex: -1, 'aria-hidden': 'true' }),
          );
        }),
      );
    list.replaceChildren(content);
    if (focusedId) list.querySelector(`[data-id="${CSS.escape(focusedId)}"]`)?.focus();
  }

  function renderDetail() {
    const entry = selected();
    if (entry) {
      mount(
        detailPane,
        itemDetail(entry, {
          tagColors: tagColorMap(),
          onEdit: () => {
            // Start from each tag's current color in the vault.
            const d = toDraft(entry);
            d.tagColors = Object.fromEntries(d.tags.map((t) => [t, colorOf(tagColorMap(), t)]));
            startEdit(d, 'edit');
          },
          onDelete: () => void remove(entry),
          onTogglePin: () => void togglePin(entry),
        }),
      );
      return;
    }
    mount(
      detailPane,
      h(
        'div',
        { class: 'pm-placeholder' },
        h('div', { class: 'pm-placeholder-icon' }, icon('key-round', 28, { strokeWidth: 1.5 })),
        entries.length === 0
          ? [
              h('h3', {}, 'Your vault is empty'),
              h('p', { class: 'muted' }, 'Add an item or import from another password manager.'),
              h(
                'div',
                { class: 'pm-placeholder-actions' },
                h('button', { type: 'button', class: 'btn btn-primary', onClick: newItem }, icon('plus', 16), ' New item'),
                h('button', { type: 'button', class: 'btn btn-ghost', onClick: openImport }, icon('file-up', 16), ' Import'),
              ),
            ]
          : [h('h3', {}, 'Select an item'), h('p', { class: 'muted' }, 'Choose an item from the list to see its details.')],
      ),
    );
  }

  /* ---------- editing ---------- */
  const dirty = () => draft !== null && JSON.stringify(draft) !== baseline;
  const confirmDiscard = () => !dirty() || window.confirm('You have unsaved changes. Discard them?');

  function startEdit(d, m) {
    editor?.dispose();
    draft = d;
    baseline = JSON.stringify(d);
    mode = m;
    const current = selected();
    editor = createEntryEditor({
      draft,
      tagColors: tagColorMap(),
      onSave: () => void save(),
      onCancel: () => confirmDiscard() && (stopEdit(), render()),
      onDelete: m === 'edit' && current ? () => void remove(current) : undefined,
    });
    mount(detailPane, editor.el);
    editor.focus();
  }

  /** Leave edit mode; call render() afterwards to show the item again. */
  function stopEdit() {
    editor?.dispose();
    editor = null;
    draft = null;
    baseline = '';
    mode = 'view';
  }

  function newItem() {
    if (!confirmDiscard()) return;
    selectedId = null;
    startEdit(emptyDraft(), 'new');
    renderList();
  }

  function select(id) {
    if (id === selectedId && mode === 'view') return;
    if (!confirmDiscard()) return;
    stopEdit();
    selectedId = id;
    render();
  }

  const upsert = (saved) => {
    entries = entries.some((e) => e.id === saved.id) ? entries.map((e) => (e.id === saved.id ? saved : e)) : [...entries, saved];
  };

  async function save() {
    if (!draft) return;
    editor.setSaving(true);
    try {
      // Drop rows that were added but left blank (a bare "https://", an empty custom field).
      const cleaned = {
        ...draft,
        websites: draft.websites.map((w) => w.trim()).filter((w) => w && !/^https?:\/\/$/i.test(w)),
        customFields: draft.customFields.filter((f) => f.name.trim() || f.value.trim()),
        tags: [...new Set(draft.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))],
      };
      cleaned.tagColors = Object.fromEntries(cleaned.tags.map((t) => [t, draft.tagColors?.[t] ?? colorOf(tagColorMap(), t)]));
      const wasNew = mode === 'new';
      const saved = await api.vault.save(cleaned);
      upsert(saved);
      savedTags = { ...savedTags, ...saved.tagColors };
      selectedId = saved.id;
      stopEdit();
      render();
      toast(wasNew ? 'Item created' : 'Item updated', 'success');
    } catch (e) {
      editor?.setSaving(false);
      toast(errorText(e), 'error');
    }
  }

  /* ---------- multi-select ---------- */
  function startPicking() {
    if (!confirmDiscard()) return;
    stopEdit();
    picked = new Set();
    picking = true;
    render();
  }

  function stopPicking() {
    picking = false;
    picked = new Set();
    render();
  }

  function togglePick(id) {
    if (picked.has(id)) picked.delete(id);
    else picked.add(id);
    renderListHead();
    renderList();
  }

  async function bulkPin() {
    const chosen = pickedItems();
    const pin = !chosen.every((e) => e.pinned);
    try {
      for (const e of chosen) if (e.pinned !== pin) upsert(await api.vault.setPinned(e.id, pin));
      toast(pin ? 'Added to favorites' : 'Removed from favorites', 'success');
    } catch (err) {
      toast(errorText(err), 'error');
    }
    render();
  }

  async function bulkDelete() {
    const chosen = pickedItems();
    const label = plural(chosen.length, 'item');
    if (!window.confirm(`Delete ${label}? This cannot be undone.`)) return;
    const removed = new Set();
    try {
      for (const e of chosen) {
        await api.vault.remove(e.id);
        removed.add(e.id);
      }
      toast(`Deleted ${label}`, 'success');
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      entries = entries.filter((e) => !removed.has(e.id));
      if (selectedId && removed.has(selectedId)) selectedId = null;
      stopPicking();
    }
  }

  /* ---------- single item actions ---------- */
  async function remove(entry) {
    if (!window.confirm(`Delete "${entry.title}"? This cannot be undone.`)) return;
    try {
      await api.vault.remove(entry.id);
      entries = entries.filter((e) => e.id !== entry.id);
      if (selectedId === entry.id) {
        stopEdit();
        selectedId = null;
      }
      render();
      toast('Item deleted', 'success');
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  async function togglePin(entry) {
    try {
      upsert(await api.vault.setPinned(entry.id, !entry.pinned));
      render();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  /* ---------- import ---------- */
  function openImport() {
    closeImport?.();
    closeImport = openImportDialog(pm, {
      onClose: () => (closeImport = null),
      onImported: (added) => {
        closeImport = null;
        entries = [...entries, ...added];
        view = { kind: 'all' };
        if (added[0] && !draft) selectedId = added[0].id;
        render();
        api.vault
          .tags()
          .then((t) => {
            savedTags = t;
            render();
          })
          .catch((e) => toast(errorText(e), 'error'));
      },
    });
  }

  /* ---------- delete a tag (sidebar) ---------- */
  function openTagDialog(tag) {
    closeTagDialog?.();
    let busy = false;
    const n = entries.filter((e) => e.tags.includes(tag)).length;
    const closeBtn = h('button', { type: 'button', class: 'icon-btn tag-del-close', title: 'Close', 'aria-label': 'Close', onClick: () => close() }, icon('x', 16));
    const cancelBtn = h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => close(), autofocus: true }, 'Cancel');
    const deleteBtn = h('button', { type: 'button', class: 'btn btn-danger', onClick: () => void doDelete() }, 'Delete tag');

    async function doDelete() {
      busy = true;
      for (const b of [closeBtn, cancelBtn, deleteBtn]) b.disabled = true;
      deleteBtn.textContent = 'Deleting…';
      try {
        entries = await api.vault.deleteTag(tag);
        savedTags = Object.fromEntries(Object.entries(savedTags).filter(([t]) => t !== tag));
        toast(`Tag "${tag}" deleted`, 'success');
      } catch (err) {
        toast(errorText(err), 'error');
      } finally {
        busy = false;
        close();
        render();
      }
    }

    const backdrop = h(
      'div',
      { class: 'modal-backdrop', onMousedown: (e) => e.target === e.currentTarget && !busy && close() },
      h(
        'div',
        { class: 'card modal tag-del-modal', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'tag-del-title', 'aria-describedby': 'tag-del-text' },
        closeBtn,
        h('div', { class: 'tag-del-icon', 'aria-hidden': 'true' }, icon('tag', 18)),
        h('h3', { id: 'tag-del-title' }, `Delete tag "${tag}"?`),
        h(
          'p',
          { id: 'tag-del-text', class: 'muted' },
          n === 0
            ? 'No items use this tag. It will be removed from your tag list.'
            : `This tag will be removed from ${plural(n, 'item')}. The items themselves won't be deleted.`,
        ),
        h('div', { class: 'modal-actions' }, cancelBtn, deleteBtn),
      ),
    );
    const offEscape = onEscape(() => !busy && close());
    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      offEscape();
      backdrop.remove();
      closeTagDialog = null;
    }
    closeTagDialog = close;
    pm.append(backdrop);
    cancelBtn.focus();
  }

  /* ---------- session ---------- */
  // The session still ends after 10 minutes; warn a minute before and return to sign-in when it does.
  const left = expiresAt - Date.now();
  const warnTimer = setTimeout(() => toast('Your access ends in 1 minute. Save any changes.', 'info'), Math.max(0, left - 60_000));
  const endTimer = setTimeout(onExpired, Math.max(0, left));

  /* ---------- load ---------- */
  let disposed = false;
  render();
  Promise.all([api.vault.list(), api.vault.tags()])
    .then(([items, tags]) => {
      if (disposed) return;
      entries = items;
      savedTags = tags;
    })
    .catch((e) => toast(errorText(e), 'error'))
    .finally(() => {
      if (disposed) return;
      loading = false;
      render();
    });

  return () => {
    disposed = true;
    clearTimeout(warnTimer);
    clearTimeout(endTimer);
    editor?.dispose();
    closeImport?.();
    closeTagDialog?.();
  };
}
