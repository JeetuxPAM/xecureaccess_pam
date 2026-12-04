import { useEffect, useRef, useState } from 'react';
import { Lock, Timer } from 'lucide-react';
import { useToast } from '../components/Toast';

/** Must match SESSION_MS in electron/vault.ts (used only to draw the progress bar). */
export const SESSION_TOTAL_MS = 10 * 60 * 1000;
const WARN_MS = 60 * 1000;

const fmt = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

interface Props {
  expiresAt: number;
  onExpired(): void;
  onLock(): void;
}

/** Live countdown of the vault session. Calls onExpired when it reaches zero. */
export default function SessionTimer({ expiresAt, onExpired, onLock }: Props) {
  const toast = useToast();
  const [now, setNow] = useState(Date.now());
  const warned = useRef(false);
  const expired = useRef(false);
  const remaining = expiresAt - now;

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (remaining <= 0 && !expired.current) {
      expired.current = true;
      onExpired();
    } else if (remaining <= WARN_MS && remaining > 0 && !warned.current) {
      warned.current = true;
      toast('Your access ends in 1 minute. Save any changes.', 'info');
    }
  }, [remaining, onExpired, toast]);

  const pct = Math.max(0, Math.min(100, (remaining / SESSION_TOTAL_MS) * 100));
  const ending = remaining <= WARN_MS;
  const lockTime = new Date(expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  return (
    <div className={`session-card ${ending ? 'ending' : ''}`} role="timer" aria-live="off" aria-label={`Access time left ${fmt(remaining)}`}>
      <div className="session-row">
        <Timer size={15} />
        <span className="session-label">Access time left</span>
        <span className="session-time">{fmt(remaining)}</span>
      </div>
      <div className="session-bar">
        <span style={{ width: `${pct}%` }} />
      </div>
      <div className="session-row foot">
        <span className="session-hint">{ending ? 'Ending soon' : `Until ${lockTime}`}</span>
        <button type="button" className="link-btn small session-lock" onClick={onLock}>
          <Lock size={12} /> Lock now
        </button>
      </div>
    </div>
  );
}
