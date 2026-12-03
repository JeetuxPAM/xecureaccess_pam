import { useState } from 'react';
import { Copy, Eye, EyeOff } from 'lucide-react';
import { api } from '../api';
import { errorText, useToast } from '../components/Toast';

interface Props {
  id: string;
  value: string;
  onChange(v: string): void;
  placeholder?: string;
  multiline?: boolean;
  /** Extra buttons rendered next to eye/copy (e.g. a password generator). */
  extra?: React.ReactNode;
}

/** A masked input (or multi-line textarea) with show/hide and copy-to-clipboard buttons. */
export default function SecretField({ id, value, onChange, placeholder, multiline, extra }: Props) {
  const toast = useToast();
  const [shown, setShown] = useState(false);

  const copy = async () => {
    if (!value) return;
    try {
      await api.clipboard.copySecret(value, 30_000);
      toast('Copied — clipboard clears in 30s', 'success');
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };

  return (
    <div className={`secret-field ${multiline ? 'multi' : ''}`}>
      {multiline ? (
        <textarea
          id={id}
          className={`input mono ${shown ? '' : 'masked'}`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          rows={4}
          spellCheck={false}
          autoComplete="off"
        />
      ) : (
        <input
          id={id}
          type={shown ? 'text' : 'password'}
          className="input mono"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          spellCheck={false}
          autoComplete="new-password"
        />
      )}
      <div className="secret-actions">
        {extra}
        <button type="button" className="icon-btn" title={shown ? 'Hide' : 'Show'} aria-label={shown ? 'Hide' : 'Show'} onClick={() => setShown((s) => !s)}>
          {shown ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
        <button type="button" className="icon-btn" title="Copy" aria-label="Copy" onClick={copy} disabled={!value}>
          <Copy size={16} />
        </button>
      </div>
    </div>
  );
}
