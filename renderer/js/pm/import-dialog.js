import { api } from '../api.js';
import { errorText, h, icon, onEscape, plural, toast } from '../dom.js';
import { parseImportFile } from './importers.js';

const SOURCES = ['1Password', 'Bitwarden', 'LastPass', 'Proton Pass', 'Chrome / Edge', 'Firefox', 'KeePass'];

/**
 * Dialog for importing an export file from another password manager.
 * Appended to `parent`; calls onImported(addedItems) after a successful import. Returns a close function.
 */
export function openImportDialog(parent, { onClose, onImported }) {
  let result = null;
  let busy = false;

  const fileInput = h('input', { type: 'file', accept: '.csv,.json,text/csv,application/json', hidden: true });
  const dropTitle = h('span', { class: 'dropzone-title' }, 'Choose a file or drag it here');
  const dropzone = h(
    'button',
    {
      type: 'button',
      class: 'dropzone',
      onClick: () => fileInput.click(),
      onDragover: (e) => {
        e.preventDefault();
        dropzone.classList.add('over');
      },
      onDragleave: () => dropzone.classList.remove('over'),
      onDrop: (e) => {
        e.preventDefault();
        dropzone.classList.remove('over');
        void read(e.dataTransfer.files[0]);
      },
    },
    icon('file-up', 22, { strokeWidth: 1.6 }),
    dropTitle,
    h('span', { class: 'muted small' }, 'CSV or unencrypted JSON export'),
  );
  fileInput.addEventListener('change', () => {
    void read(fileInput.files?.[0]);
    fileInput.value = '';
  });

  const error = h('p', { class: 'field-error', hidden: true });
  const summary = h('div', { class: 'import-summary', hidden: true });
  const importBtn = h('button', { type: 'button', class: 'btn btn-primary', onClick: () => void doImport() });

  function render() {
    const n = result?.items.length ?? 0;
    summary.hidden = !result;
    summary.replaceChildren(
      ...(result
        ? [
            h('strong', {}, n),
            ` item${n === 1 ? '' : 's'} ready to import`,
            result.skipped > 0 && h('span', { class: 'muted' }, ` · ${result.skipped} empty row${result.skipped === 1 ? '' : 's'} skipped`),
          ].filter(Boolean)
        : []),
    );
    importBtn.disabled = !result || busy;
    importBtn.textContent = busy ? 'Importing…' : result ? `Import ${plural(n, 'item')}` : 'Import';
  }

  const setError = (text) => {
    error.textContent = text;
    error.hidden = !text;
  };

  async function read(file) {
    if (!file) return;
    dropTitle.textContent = file.name;
    result = null;
    setError('');
    render();
    try {
      result = await parseImportFile(file);
    } catch (e) {
      setError(errorText(e));
    }
    render();
  }

  async function doImport() {
    if (!result) return;
    busy = true;
    render();
    try {
      const added = await api.vault.importMany(result.items);
      toast(`Imported ${plural(added.length, 'item')}`, 'success');
      close(false);
      onImported(added);
    } catch (e) {
      setError(errorText(e));
    } finally {
      busy = false;
      render();
    }
  }

  const backdrop = h(
    'div',
    { class: 'modal-backdrop', onMousedown: (e) => e.target === e.currentTarget && close() },
    h(
      'div',
      { class: 'card modal import-modal', role: 'dialog', 'aria-labelledby': 'import-title' },
      h(
        'div',
        { class: 'modal-head' },
        h('div', {}, h('h3', { id: 'import-title' }, 'Import items'), h('p', { class: 'muted small' }, 'Bring your passwords over from another password manager.')),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onClick: () => close() }, icon('x', 18)),
      ),
      dropzone,
      fileInput,
      h('div', { class: 'import-sources' }, SOURCES.map((s) => h('span', { class: 'source-pill' }, s))),
      error,
      summary,
      h('p', { class: 'import-warn' }, 'Export files contain your passwords in plain text. Delete the file once the import is done.'),
      h('div', { class: 'modal-actions' }, h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => close() }, 'Cancel'), importBtn),
    ),
  );

  const offEscape = onEscape(() => !busy && close());
  let closed = false;
  /** notify=false when closing because the import finished (onImported is called instead). */
  function close(notify = true) {
    if (closed) return;
    closed = true;
    offEscape();
    backdrop.remove();
    if (notify) onClose?.();
  }

  render();
  parent.append(backdrop);
  return close;
}
