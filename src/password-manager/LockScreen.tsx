import { useState } from 'react';
import { Eye, EyeOff, LockKeyhole, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import { errorText } from '../components/Toast';
import { passwordStrength } from './util';

interface Props {
  mode: 'setup' | 'unlock';
  onUnlocked(): void;
}

/** Master-password gate shown every time the Password Manager is opened. */
export default function LockScreen({ mode, onUnlocked }: Props) {
  const [pw, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [ack, setAck] = useState(false);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const setup = mode === 'setup';
  const strength = passwordStrength(pw);
  const canSubmit = setup ? pw.length >= 8 && pw === confirm && ack : pw.length > 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || busy) return;
    setBusy(true);
    setError('');
    try {
      await (setup ? api.vault.setup(pw) : api.vault.unlock(pw));
      setPw('');
      setConfirm('');
      onUnlocked();
    } catch (err) {
      setError(errorText(err));
      setPw('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="lock-screen">
      <form className="lock-card" onSubmit={submit}>
        <div className="lock-icon">
          <LockKeyhole size={22} strokeWidth={1.75} />
        </div>
        <h2>{setup ? 'Create your master password' : 'Unlock your vault'}</h2>
        <p className="lock-sub">
          {setup
            ? 'This password encrypts your vault on this device. It is never stored or sent anywhere.'
            : 'Enter your master password to access your saved items.'}
        </p>

        <label className="field-label" htmlFor="master-pw">
          Master password
        </label>
        <div className="input-affix">
          <input
            id="master-pw"
            className={`input ${error ? 'invalid' : ''}`}
            type={shown ? 'text' : 'password'}
            value={pw}
            onChange={(e) => {
              setPw(e.target.value);
              setError('');
            }}
            autoFocus
            autoComplete={setup ? 'new-password' : 'current-password'}
            placeholder={setup ? 'At least 8 characters' : 'Master password'}
          />
          <button type="button" className="icon-btn" aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => setShown((s) => !s)}>
            {shown ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>

        {setup && (
          <>
            <div className="strength-meter" aria-hidden>
              <span className={pw ? `on ${strength}` : ''} />
              <span className={strength === 'fair' || strength === 'strong' ? `on ${strength}` : ''} />
              <span className={strength === 'strong' ? 'on strong' : ''} />
            </div>
            <label className="field-label" htmlFor="master-confirm">
              Confirm master password
            </label>
            <input
              id="master-confirm"
              className={`input ${confirm && confirm !== pw ? 'invalid' : ''}`}
              type={shown ? 'text' : 'password'}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
            />
            {confirm && confirm !== pw && <p className="field-error">Passwords don’t match.</p>}
            <label className="lock-ack">
              <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
              I understand that if I forget my master password, my vault can’t be recovered.
            </label>
          </>
        )}

        {error && <p className="field-error">{error}</p>}

        <button type="submit" className="btn btn-primary btn-block lock-submit" disabled={!canSubmit || busy}>
          {busy ? (setup ? 'Creating vault…' : 'Unlocking…') : setup ? 'Create vault' : 'Unlock'}
        </button>

        <p className="lock-foot">
          <ShieldCheck size={13} /> End-to-end encrypted on this device
        </p>
      </form>
    </div>
  );
}
