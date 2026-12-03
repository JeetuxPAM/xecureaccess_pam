import { useState, type ReactNode } from 'react';
import { ArrowLeft, Check, Copy, Eye, EyeOff, KeyRound, LockKeyhole, Mail, ShieldCheck, Timer } from 'lucide-react';
import type { AuthResult, VaultStatus } from '../../shared/types';
import { api } from '../api';
import { errorText, useToast } from '../components/Toast';
import { passwordStrength } from './util';

type View = 'signin' | 'signup' | 'forgot' | 'recovery-key';

interface Props {
  status: VaultStatus;
  /** Shown above the sign-in form, e.g. when the session timed out. */
  notice?: string;
  onUnlocked(): void;
}

/** Account gate shown whenever the vault is locked (first visit, manual lock, or session expiry). */
export default function LockScreen({ status, notice, onUnlocked }: Props) {
  const [view, setView] = useState<View>(status.hasAccount ? 'signin' : 'signup');
  const [email, setEmail] = useState(status.email ?? '');
  const [recoveryKey, setRecoveryKey] = useState('');

  /** After any successful auth: show a newly issued recovery key first, otherwise go straight in. */
  const done = (res: AuthResult) => {
    if (res.recoveryKey) {
      setRecoveryKey(res.recoveryKey);
      setView('recovery-key');
    } else onUnlocked();
  };

  return (
    <div className="lock-screen">
      {view === 'signin' && (
        <SignIn email={email} setEmail={setEmail} onDone={done} onForgot={() => setView('forgot')} notice={notice} />
      )}
      {view === 'signup' && <SignUp email={email} setEmail={setEmail} onDone={done} />}
      {view === 'forgot' && <Forgot email={email} setEmail={setEmail} onDone={done} onBack={() => setView('signin')} />}
      {view === 'recovery-key' && (
        <RecoveryKey
          value={recoveryKey}
          onContinue={() => {
            setRecoveryKey('');
            onUnlocked();
          }}
        />
      )}
    </div>
  );
}

/* ---------- shared pieces ---------- */

function Card({ icon, title, sub, children, onSubmit }: { icon: ReactNode; title: string; sub: string; children: ReactNode; onSubmit?(): void }) {
  return (
    <form
      className="lock-card"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit?.();
      }}
    >
      <div className="lock-icon">{icon}</div>
      <h2>{title}</h2>
      <p className="lock-sub">{sub}</p>
      {children}
    </form>
  );
}

function EmailField({ value, onChange, autoFocus }: { value: string; onChange(v: string): void; autoFocus?: boolean }) {
  return (
    <>
      <label className="field-label" htmlFor="auth-email">Email</label>
      <div className="input-icon">
        <Mail size={15} />
        <input
          id="auth-email"
          className="input auth-input"
          type="email"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="you@company.com"
          autoComplete="username"
          autoFocus={autoFocus}
          required
        />
      </div>
    </>
  );
}

function PasswordField(props: {
  id: string;
  label: ReactNode;
  value: string;
  onChange(v: string): void;
  autoComplete: string;
  placeholder?: string;
  autoFocus?: boolean;
  invalid?: boolean;
}) {
  const [shown, setShown] = useState(false);
  return (
    <>
      <div className="field-label row-between">{props.label}</div>
      <div className="input-affix">
        <input
          id={props.id}
          className={`input auth-input ${props.invalid ? 'invalid' : ''}`}
          type={shown ? 'text' : 'password'}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          autoComplete={props.autoComplete}
          placeholder={props.placeholder}
          autoFocus={props.autoFocus}
          required
        />
        <button type="button" className="icon-btn" aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => setShown((s) => !s)}>
          {shown ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </>
  );
}

function StrengthMeter({ password }: { password: string }) {
  const s = passwordStrength(password);
  return (
    <div className="strength-meter" aria-hidden>
      <span className={password ? `on ${s}` : ''} />
      <span className={s === 'fair' || s === 'strong' ? `on ${s}` : ''} />
      <span className={s === 'strong' ? 'on strong' : ''} />
    </div>
  );
}

function useSubmit(action: () => Promise<AuthResult>, onDone: (r: AuthResult) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      onDone(await action());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

const Foot = () => (
  <p className="lock-foot">
    <ShieldCheck size={13} /> Encrypted on this device · never sent anywhere
  </p>
);

/* ---------- views ---------- */

function SignIn({
  email,
  setEmail,
  onDone,
  onForgot,
  notice,
}: {
  email: string;
  setEmail(v: string): void;
  onDone(r: AuthResult): void;
  onForgot(): void;
  notice?: string;
}) {
  const [pw, setPw] = useState('');
  const { busy, error, setError, run } = useSubmit(() => api.vault.unlock(email, pw), onDone);
  return (
    <Card
      icon={<LockKeyhole size={22} strokeWidth={1.75} />}
      title="Sign in to your vault"
      sub="Enter your email and password to access your saved items."
      onSubmit={() => {
        if (email && pw) void run().then(() => setPw(''));
      }}
    >
      {notice && (
        <div className="lock-notice" role="status">
          <Timer size={15} /> {notice}
        </div>
      )}
      <EmailField value={email} onChange={(v) => { setEmail(v); setError(''); }} autoFocus={!email} />
      <PasswordField
        id="auth-password"
        label={
          <>
            <label htmlFor="auth-password">Password</label>
            <button type="button" className="link-btn small" onClick={onForgot}>
              Forgot password?
            </button>
          </>
        }
        value={pw}
        onChange={(v) => { setPw(v); setError(''); }}
        autoComplete="current-password"
        autoFocus={Boolean(email)}
        invalid={Boolean(error)}
      />
      {error && <p className="field-error">{error}</p>}
      <button type="submit" className="btn btn-primary btn-block lock-submit" disabled={!email || !pw || busy}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
      <Foot />
    </Card>
  );
}

function SignUp({ email, setEmail, onDone }: { email: string; setEmail(v: string): void; onDone(r: AuthResult): void }) {
  const [pw, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [ack, setAck] = useState(false);
  const { busy, error, run } = useSubmit(() => api.vault.setup(email, pw), onDone);
  const valid = email && pw.length >= 8 && pw === confirm && ack;
  return (
    <Card
      icon={<LockKeyhole size={22} strokeWidth={1.75} />}
      title="Create your vault account"
      sub="Your password encrypts the vault on this device. It is never stored or sent anywhere."
      onSubmit={() => valid && void run()}
    >
      <EmailField value={email} onChange={setEmail} autoFocus />
      <PasswordField
        id="auth-new-password"
        label={<label htmlFor="auth-new-password">Password</label>}
        value={pw}
        onChange={setPw}
        autoComplete="new-password"
        placeholder="At least 8 characters"
      />
      <StrengthMeter password={pw} />
      <PasswordField
        id="auth-confirm"
        label={<label htmlFor="auth-confirm">Confirm password</label>}
        value={confirm}
        onChange={setConfirm}
        autoComplete="new-password"
        invalid={Boolean(confirm) && confirm !== pw}
      />
      {confirm && confirm !== pw && <p className="field-error">Passwords don’t match.</p>}
      <label className="lock-ack">
        <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
        I understand my password can only be reset with the recovery key I’ll get next.
      </label>
      {error && <p className="field-error">{error}</p>}
      <button type="submit" className="btn btn-primary btn-block lock-submit" disabled={!valid || busy}>
        {busy ? 'Creating account…' : 'Create account'}
      </button>
      <Foot />
    </Card>
  );
}

function Forgot({ email, setEmail, onDone, onBack }: { email: string; setEmail(v: string): void; onDone(r: AuthResult): void; onBack(): void }) {
  const [key, setKey] = useState('');
  const [pw, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const { busy, error, run } = useSubmit(() => api.vault.recover(email, key, pw), onDone);
  const valid = email && key.trim() && pw.length >= 8 && pw === confirm;
  return (
    <Card
      icon={<KeyRound size={22} strokeWidth={1.75} />}
      title="Reset your password"
      sub="Use the recovery key you saved when you created your account. Your items stay intact."
      onSubmit={() => valid && void run()}
    >
      <EmailField value={email} onChange={setEmail} autoFocus={!email} />
      <label className="field-label" htmlFor="auth-recovery">Recovery key</label>
      <input
        id="auth-recovery"
        className="input auth-input mono"
        value={key}
        onChange={(e) => setKey(e.target.value)}
        placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
        autoComplete="off"
        spellCheck={false}
        autoFocus={Boolean(email)}
      />
      <PasswordField
        id="auth-reset-password"
        label={<label htmlFor="auth-reset-password">New password</label>}
        value={pw}
        onChange={setPw}
        autoComplete="new-password"
        placeholder="At least 8 characters"
      />
      <StrengthMeter password={pw} />
      <PasswordField
        id="auth-reset-confirm"
        label={<label htmlFor="auth-reset-confirm">Confirm new password</label>}
        value={confirm}
        onChange={setConfirm}
        autoComplete="new-password"
        invalid={Boolean(confirm) && confirm !== pw}
      />
      {confirm && confirm !== pw && <p className="field-error">Passwords don’t match.</p>}
      {error && <p className="field-error">{error}</p>}
      <button type="submit" className="btn btn-primary btn-block lock-submit" disabled={!valid || busy}>
        {busy ? 'Resetting…' : 'Reset password'}
      </button>
      <p className="lock-help">Lost your recovery key too? The vault can’t be decrypted without your password or recovery key.</p>
      <button type="button" className="link-btn lock-back" onClick={onBack}>
        <ArrowLeft size={14} /> Back to sign in
      </button>
    </Card>
  );
}

function RecoveryKey({ value, onContinue }: { value: string; onContinue(): void }) {
  const toast = useToast();
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <Card
      icon={<KeyRound size={22} strokeWidth={1.75} />}
      title="Save your recovery key"
      sub="If you forget your password, this key is the only way to reset it. It won’t be shown again."
      onSubmit={() => saved && onContinue()}
    >
      <div className="recovery-key" aria-label="Recovery key">
        {value}
      </div>
      <button
        type="button"
        className="btn btn-ghost btn-block"
        onClick={async () => {
          try {
            await api.clipboard.copySecret(value, 120_000);
            setCopied(true);
            toast('Recovery key copied — clipboard clears in 2 minutes', 'success');
          } catch (e) {
            toast(errorText(e), 'error');
          }
        }}
      >
        {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy recovery key'}
      </button>
      <p className="lock-help">Store it somewhere safe and separate from this computer, such as a printed copy or your company’s secrets store.</p>
      <label className="lock-ack">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        I’ve saved my recovery key somewhere safe.
      </label>
      <button type="submit" className="btn btn-primary btn-block lock-submit" disabled={!saved}>
        Continue to vault
      </button>
    </Card>
  );
}
