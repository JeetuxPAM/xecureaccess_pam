import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw, ShieldAlert, ShieldCheck, SlidersHorizontal, X } from 'lucide-react';
import { passwordStrength } from './util';

const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%^&*-_=+?';

export interface GeneratorOptions {
  length: number;
  symbols: boolean;
  upper: boolean;
  digits: boolean;
}

export const DEFAULT_OPTIONS: GeneratorOptions = { length: 20, symbols: true, upper: true, digits: true };
export const MIN_LENGTH = 8;
export const MAX_LENGTH = 64;

/** Unbiased random index below n, from the OS random source. */
function randomIndex(n: number): number {
  const max = 2 ** 32 - (2 ** 32 % n);
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0] >= max);
  return buf[0] % n;
}

/** Random password that contains at least one character from every enabled set. */
export function generatePassword(opts: GeneratorOptions = DEFAULT_OPTIONS): string {
  const sets = [LOWER];
  if (opts.upper) sets.push(UPPER);
  if (opts.digits) sets.push(DIGITS);
  if (opts.symbols) sets.push(SYMBOLS);
  const all = sets.join('');
  for (;;) {
    const pw = Array.from({ length: opts.length }, () => all[randomIndex(all.length)]).join('');
    if (sets.every((s) => [...pw].some((c) => s.includes(c)))) return pw;
  }
}

interface Props {
  onUse(password: string): void;
  onClose(): void;
}

/** Side panel for generating a random password with length and character-set options. */
export default function PasswordGenerator({ onUse, onClose }: Props) {
  const [opts, setOpts] = useState<GeneratorOptions>(DEFAULT_OPTIONS);
  const [value, setValue] = useState(() => generatePassword(DEFAULT_OPTIONS));
  const regenerate = useCallback((o: GeneratorOptions) => setValue(generatePassword(o)), []);

  const update = (patch: Partial<GeneratorOptions>) => {
    const next = { ...opts, ...patch };
    setOpts(next);
    regenerate(next);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const strength = passwordStrength(value);
  const fill = ((opts.length - MIN_LENGTH) / (MAX_LENGTH - MIN_LENGTH)) * 100;

  return createPortal(
    <div className="gen-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="gen-panel" role="dialog" aria-modal="true" aria-label="Password generator">
        <div className="gen-head">
          <button type="button" className="icon-btn gen-round" title="Close" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
          <div className="gen-head-actions">
            <button type="button" className="btn btn-primary gen-use" onClick={() => onUse(value)}>
              Use password
            </button>
            <button type="button" className="icon-btn gen-round" title="Generate another" aria-label="Generate another" onClick={() => regenerate(opts)}>
              <RefreshCw size={16} />
            </button>
          </div>
        </div>

        <div className="gen-preview">
          <p className="gen-value" aria-live="polite">
            {[...value].map((c, i) => (
              <span key={i} className={DIGITS.includes(c) ? 'd' : SYMBOLS.includes(c) ? 's' : undefined}>
                {c}
              </span>
            ))}
          </p>
          {strength && (
            <span className={`gen-strength ${strength}`}>
              {strength === 'strong' ? <ShieldCheck size={16} /> : <ShieldAlert size={16} />}
              {strength === 'strong' ? 'Strong' : strength === 'fair' ? 'Fair' : 'Weak'}
            </span>
          )}
        </div>

        <div className="gen-options">
          <div className="gen-row">
            <span>Type</span>
            <span className="gen-type">Random password</span>
          </div>
          <div className="gen-length">
            <div className="gen-length-head">
              <label htmlFor="gen-length">Length</label>
              <span className="gen-length-value">{opts.length} characters</span>
            </div>
            <input
              id="gen-length"
              type="range"
              className="gen-range"
              min={MIN_LENGTH}
              max={MAX_LENGTH}
              value={opts.length}
              style={{ '--fill': `${fill}%` } as React.CSSProperties}
              onChange={(e) => update({ length: Number(e.target.value) })}
            />
          </div>
          <section className="gen-card" aria-labelledby="gen-card-title">
            <h4 id="gen-card-title" className="gen-card-title">
              <SlidersHorizontal size={15} /> Password options
            </h4>
            <div className="gen-card-body">
              {(
                [
                  ['symbols', 'Special characters (!&*)'],
                  ['upper', 'Capital letters (A-Z)'],
                  ['digits', 'Include numbers (0-9)'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="gen-row gen-switch">
                  <span>{label}</span>
                  <input type="checkbox" role="switch" checked={opts[key]} onChange={(e) => update({ [key]: e.target.checked })} />
                  <span className="switch" aria-hidden />
                </label>
              ))}
            </div>
          </section>
        </div>
      </aside>
    </div>,
    document.body,
  );
}
