import { useEffect, useRef, useState } from 'react';
import { FileUp, X } from 'lucide-react';
import type { VaultEntry } from '../../shared/types';
import { api } from '../api';
import { errorText, useToast } from '../components/Toast';
import { parseImportFile, type ImportResult } from './importers';

const SOURCES = ['1Password', 'Bitwarden', 'LastPass', 'Proton Pass', 'Chrome / Edge', 'Firefox', 'KeePass'];

interface Props {
  onClose(): void;
  onImported(items: VaultEntry[]): void;
}

export default function ImportDialog({ onClose, onImported }: Props) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const read = async (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    setResult(null);
    setError('');
    try {
      setResult(await parseImportFile(file));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const doImport = async () => {
    if (!result) return;
    setBusy(true);
    try {
      const added = await api.vault.importMany(result.items);
      toast(`Imported ${added.length} item${added.length === 1 ? '' : 's'}`, 'success');
      onImported(added);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card modal import-modal" role="dialog" aria-labelledby="import-title">
        <div className="modal-head">
          <div>
            <h3 id="import-title">Import items</h3>
            <p className="muted small">Bring your passwords over from another password manager.</p>
          </div>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <button
          type="button"
          className={`dropzone ${dragging ? 'over' : ''}`}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void read(e.dataTransfer.files[0]);
          }}
        >
          <FileUp size={22} strokeWidth={1.6} />
          <span className="dropzone-title">{fileName || 'Choose a file or drag it here'}</span>
          <span className="muted small">CSV or unencrypted JSON export</span>
        </button>
        <input
          ref={input}
          type="file"
          accept=".csv,.json,text/csv,application/json"
          hidden
          onChange={(e) => {
            void read(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        <div className="import-sources">
          {SOURCES.map((s) => (
            <span key={s} className="source-pill">{s}</span>
          ))}
        </div>

        {error && <p className="field-error">{error}</p>}
        {result && (
          <div className="import-summary">
            <strong>{result.items.length}</strong> item{result.items.length === 1 ? '' : 's'} ready to import
            {result.skipped > 0 && <span className="muted"> · {result.skipped} empty row{result.skipped === 1 ? '' : 's'} skipped</span>}
          </div>
        )}

        <p className="import-warn">
          Export files contain your passwords in plain text. Delete the file once the import is done.
        </p>

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={!result || busy} onClick={doImport}>
            {busy ? 'Importing…' : result ? `Import ${result.items.length} item${result.items.length === 1 ? '' : 's'}` : 'Import'}
          </button>
        </div>
      </div>
    </div>
  );
}
