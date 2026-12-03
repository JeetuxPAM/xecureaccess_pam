import { useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Globe,
  KeyRound,
  ListPlus,
  Lock,
  Pencil,
  Star,
  Tag,
  Trash2,
  User,
} from 'lucide-react';
import type { VaultEntry } from '../../shared/types';
import { api } from '../api';
import { errorText, useToast } from '../components/Toast';
import { avatarColors, formatDateTime, passwordStrength } from './util';

interface Props {
  entry: VaultEntry;
  reused: boolean;
  onEdit(): void;
  onDelete(): void;
  onTogglePin(): void;
}

export default function ItemDetail({ entry, reused, onEdit, onDelete, onTogglePin }: Props) {
  const strength = passwordStrength(entry.password);
  const issue =
    strength === 'weak'
      ? { title: 'Weak password', text: 'This password is easy to guess. Change it at the service and update this item.' }
      : reused
        ? { title: 'Reused password', text: 'Another item in this vault uses the same password. Use a unique password for each account.' }
        : null;

  return (
    <div className="detail">
      <header className="detail-head">
        <div className="avatar lg" style={avatarColors(entry.title)}>
          {entry.title.charAt(0).toUpperCase()}
        </div>
        <div className="detail-title">
          <h2>{entry.title}</h2>
          {entry.tags.length > 0 && (
            <div className="detail-tags">
              {entry.tags.map((t) => (
                <span className="chip small" key={t}>{t}</span>
              ))}
            </div>
          )}
        </div>
        <div className="detail-actions">
          <button
            className={`icon-btn star ${entry.pinned ? 'on' : ''}`}
            title={entry.pinned ? 'Remove from favorites' : 'Add to favorites'}
            aria-label={entry.pinned ? 'Remove from favorites' : 'Add to favorites'}
            onClick={onTogglePin}
          >
            <Star size={17} />
          </button>
          <button className="btn btn-ghost btn-sm" onClick={onEdit}>
            <Pencil size={14} /> Edit
          </button>
          <button className="icon-btn danger" title="Delete" aria-label="Delete item" onClick={onDelete}>
            <Trash2 size={17} />
          </button>
        </div>
      </header>

      <div className="detail-body">
        {issue && (
          <section className="detail-card notice">
            <AlertTriangle size={18} />
            <div>
              <strong>{issue.title}</strong>
              <p>{issue.text}</p>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={onEdit}>Change</button>
          </section>
        )}

        {(entry.username || entry.password || entry.secretKey) && (
          <section className="detail-card">
            {entry.username && <Row icon={<User size={16} />} label="Username / Key name" value={entry.username} />}
            {entry.password && (
              <Row
                icon={<KeyRound size={16} />}
                label="Password"
                value={entry.password}
                secret
                badge={strength && <span className={`strength ${strength}`}>{strength}</span>}
              />
            )}
            {entry.secretKey && <Row icon={<Lock size={16} />} label="Secret key" value={entry.secretKey} secret multiline />}
          </section>
        )}

        {entry.websites.length > 0 && (
          <section className="detail-card">
            {entry.websites.map((w, i) => (
              <Row
                key={i}
                icon={<Globe size={16} />}
                label={entry.websites.length > 1 ? `Website ${i + 1}` : 'Website'}
                value={w}
                link={/^https?:\/\//i.test(w) ? w : undefined}
              />
            ))}
          </section>
        )}

        {entry.customFields.length > 0 && (
          <section className="detail-card">
            {entry.customFields.map((f) => (
              <Row key={f.id} icon={<ListPlus size={16} />} label={f.name || 'Field'} value={f.value} secret={f.hidden} />
            ))}
          </section>
        )}

        {entry.note && (
          <section className="detail-card">
            <Row icon={<FileText size={16} />} label="Note" value={entry.note} multiline plain />
          </section>
        )}

        <section className="detail-card meta">
          <MetaRow icon={<Pencil size={15} />} label="Last modified" value={formatDateTime(entry.updatedAt)} />
          <MetaRow icon={<CalendarPlus size={15} />} label="Created" value={formatDateTime(entry.createdAt)} />
          {entry.tags.length === 0 && <MetaRow icon={<Tag size={15} />} label="Tags" value="None" />}
        </section>
      </div>
    </div>
  );
}

function Row(props: {
  icon: ReactNode;
  label: string;
  value: string;
  secret?: boolean;
  multiline?: boolean;
  /** No copy button, wraps text (for notes). */
  plain?: boolean;
  link?: string;
  badge?: ReactNode;
}) {
  const toast = useToast();
  const [shown, setShown] = useState(false);
  const masked = props.secret && !shown;

  const copy = async () => {
    try {
      if (props.secret) {
        await api.clipboard.copySecret(props.value, 30_000);
        toast(`${props.label} copied — clipboard clears in 30s`, 'success');
      } else {
        await api.clipboard.copySecret(props.value, 5 * 60_000);
        toast(`${props.label} copied`, 'success');
      }
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };

  return (
    <div className="row">
      <span className="row-icon">{props.icon}</span>
      <div className="row-main">
        <span className="row-label">{props.label}</span>
        {masked ? (
          <span className="row-value masked-dots">{'•'.repeat(Math.min(props.value.length, 16))}</span>
        ) : props.link ? (
          <a className="row-value link" href={props.link} target="_blank" rel="noreferrer">
            {props.value} <ExternalLink size={12} />
          </a>
        ) : (
          <span className={`row-value ${props.multiline ? 'pre' : ''} ${props.secret || props.multiline ? 'mono' : ''} ${props.plain ? 'plain' : ''}`}>
            {props.value}
          </span>
        )}
      </div>
      {props.badge}
      {props.secret && (
        <button className="icon-btn" title={shown ? 'Hide' : 'Reveal'} aria-label={`${shown ? 'Hide' : 'Reveal'} ${props.label}`} onClick={() => setShown((s) => !s)}>
          {shown ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      )}
      {!props.plain && (
        <button className="icon-btn" title="Copy" aria-label={`Copy ${props.label}`} onClick={copy}>
          <Copy size={16} />
        </button>
      )}
    </div>
  );
}

function MetaRow({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="row compact">
      <span className="row-icon">{icon}</span>
      <div className="row-main">
        <span className="row-label">{label}</span>
        <span className="row-value muted">{value}</span>
      </div>
    </div>
  );
}
