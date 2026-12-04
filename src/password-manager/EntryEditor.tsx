import { useEffect, useState } from 'react';
import { Eye, EyeOff, Globe, ListPlus, Plus, RefreshCw, Star, StickyNote, Trash2, X } from 'lucide-react';
import type { CustomField, VaultEntry, VaultEntryInput } from '../../shared/types';
import SecretField from './SecretField';

export const emptyDraft = (): VaultEntryInput => ({
  title: '',
  username: '',
  password: '',
  secretKey: '',
  websites: [],
  note: '',
  customFields: [],
  tags: [],
  pinned: false,
});

export const toDraft = (e: VaultEntry): VaultEntryInput => ({
  id: e.id,
  title: e.title,
  username: e.username,
  password: e.password,
  secretKey: e.secretKey,
  websites: [...e.websites],
  note: e.note,
  customFields: e.customFields.map((f) => ({ ...f })),
  tags: [...e.tags],
  pinned: e.pinned,
});

const uid = () => crypto.randomUUID();

function generatePassword(length = 20): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_=+?';
  const max = 256 - (256 % chars.length); // reject values that would bias the distribution
  const out: string[] = [];
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (b < max && out.length < length) out.push(chars[b % chars.length]);
    }
  }
  return out.join('');
}

interface Props {
  draft: VaultEntryInput;
  allTags: string[];
  saving: boolean;
  onChange(d: VaultEntryInput): void;
  onSave(): void;
  onCancel(): void;
  onDelete?(): void;
}

export default function EntryEditor({ draft, allTags, saving, onChange, onSave, onCancel, onDelete }: Props) {
  const isNew = !draft.id;
  const [noteOpen, setNoteOpen] = useState(Boolean(draft.note));
  const [tagInput, setTagInput] = useState('');
  const [titleTouched, setTitleTouched] = useState(false);
  // Secret custom fields whose value is shown while editing.
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const toggleReveal = (id: string) =>
    setRevealed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Re-evaluate when switching to a different entry.
  useEffect(() => {
    setNoteOpen(Boolean(draft.note));
    setTitleTouched(false);
    setTagInput('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.id]);

  const set = <K extends keyof VaultEntryInput>(k: K, v: VaultEntryInput[K]) => onChange({ ...draft, [k]: v });
  const setField = (id: string, patch: Partial<CustomField>) =>
    set('customFields', draft.customFields.map((f) => (f.id === id ? { ...f, ...patch } : f)));

  const addTag = (raw: string) => {
    const t = raw.trim().toLowerCase();
    if (t && !draft.tags.includes(t)) set('tags', [...draft.tags, t]);
    setTagInput('');
  };

  const titleError = titleTouched && !draft.title.trim();

  return (
    <form
      className="editor"
      onSubmit={(e) => {
        e.preventDefault();
        setTitleTouched(true);
        if (draft.title.trim()) onSave();
      }}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          setTitleTouched(true);
          if (draft.title.trim()) onSave();
        }
      }}
    >
      <div className="editor-head">
        <h3>{isNew ? 'New item' : 'Edit item'}</h3>
        <div className="editor-head-actions">
          <button
            type="button"
            className={`icon-btn star ${draft.pinned ? 'on' : ''}`}
            title={draft.pinned ? 'Unpin' : 'Pin to favourites'}
            aria-pressed={draft.pinned}
            onClick={() => set('pinned', !draft.pinned)}
          >
            <Star size={16} />
          </button>
          {onDelete && (
            <button type="button" className="icon-btn danger" title="Delete" aria-label="Delete" onClick={onDelete}>
              <Trash2 size={16} />
            </button>
          )}
          <button type="button" className="icon-btn" title="Close" aria-label="Close" onClick={onCancel}>
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="editor-body">
        <label className="field-label" htmlFor="pm-title">
          Title <span className="req">*</span>
        </label>
        <input
          id="pm-title"
          className={`input ${titleError ? 'invalid' : ''}`}
          value={draft.title}
          onChange={(e) => set('title', e.target.value)}
          onBlur={() => setTitleTouched(true)}
          placeholder="e.g. Redis password"
          autoFocus={isNew}
        />
        {titleError && <p className="field-error">Title is required.</p>}

        <label className="field-label" htmlFor="pm-user">Username / Key name</label>
        <input id="pm-user" className="input" value={draft.username} onChange={(e) => set('username', e.target.value)} placeholder="e.g. admin" autoComplete="off" />

        <label className="field-label" htmlFor="pm-pass">Password</label>
        <SecretField
          id="pm-pass"
          value={draft.password}
          onChange={(v) => set('password', v)}
          placeholder="••••••••"
          extra={
            <button type="button" className="icon-btn" title="Generate strong password" aria-label="Generate password" onClick={() => set('password', generatePassword())}>
              <RefreshCw size={16} />
            </button>
          }
        />

        <label className="field-label" htmlFor="pm-secret">Secret key</label>
        <SecretField
          id="pm-secret"
          multiline
          value={draft.secretKey}
          onChange={(v) => set('secretKey', v)}
          placeholder="API token, SSH private key, certificate…"
        />

        <h4 className="extras-heading">More details</h4>

        {draft.websites.length > 0 && (
          <div className="extra-card">
            <div className="extra-head">
              <Globe size={15} />
              <span>Websites</span>
              <button
                type="button"
                className="icon-btn extra-remove"
                title="Remove websites"
                aria-label="Remove websites"
                onClick={() => {
                  const filled = draft.websites.some((w) => w.trim() && !/^https?:\/\/$/i.test(w.trim()));
                  if (!filled || window.confirm('Remove all websites from this item?')) set('websites', []);
                }}
              >
                <X size={15} />
              </button>
            </div>
            <div className="extra-body">
              {draft.websites.map((w, i) => (
                <div className="input-row" key={i}>
                  <input
                    className="input"
                    value={w}
                    aria-label={`Website ${i + 1}`}
                    onChange={(e) => set('websites', draft.websites.map((x, j) => (j === i ? e.target.value : x)))}
                    placeholder="https://"
                    autoFocus={w === 'https://' && i === draft.websites.length - 1}
                  />
                  <button type="button" className="icon-btn" title="Remove website" aria-label="Remove website" onClick={() => set('websites', draft.websites.filter((_, j) => j !== i))}>
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
              <button type="button" className="link-btn small extra-more" onClick={() => set('websites', [...draft.websites, 'https://'])}>
                <Plus size={14} /> Add another website
              </button>
            </div>
          </div>
        )}

        {noteOpen && (
          <div className="extra-card">
            <div className="extra-head">
              <StickyNote size={15} />
              <label htmlFor="pm-note">Note</label>
              <button
                type="button"
                className="icon-btn extra-remove"
                title="Remove note"
                aria-label="Remove note"
                onClick={() => {
                  set('note', '');
                  setNoteOpen(false);
                }}
              >
                <X size={15} />
              </button>
            </div>
            <div className="extra-body">
              <textarea id="pm-note" className="input" rows={3} value={draft.note} onChange={(e) => set('note', e.target.value)} placeholder="Anything worth remembering" autoFocus={!draft.note} />
            </div>
          </div>
        )}

        {draft.customFields.length > 0 && (
          <div className="extra-card">
            <div className="extra-head">
              <ListPlus size={15} />
              <span>Custom fields</span>
              <button
                type="button"
                className="icon-btn extra-remove"
                title="Remove custom fields"
                aria-label="Remove custom fields"
                onClick={() => {
                  const filled = draft.customFields.some((f) => f.name.trim() || f.value.trim());
                  if (!filled || window.confirm('Remove all custom fields from this item?')) set('customFields', []);
                }}
              >
                <X size={15} />
              </button>
            </div>
            <div className="extra-body">
              <div className="custom-head" aria-hidden>
                <span>Name</span>
                <span>Value</span>
              </div>
              {draft.customFields.map((f) => (
                <div className="custom-row" key={f.id}>
                  <input className="input" value={f.name} onChange={(e) => setField(f.id, { name: e.target.value })} placeholder="e.g. Port" aria-label="Field name" autoFocus={!f.name && !f.value} />
                  <div className="custom-value">
                    <div className={f.hidden ? 'input-affix' : undefined}>
                      <input
                        className="input mono"
                        type={f.hidden && !revealed.has(f.id) ? 'password' : 'text'}
                        value={f.value}
                        onChange={(e) => setField(f.id, { value: e.target.value })}
                        placeholder="Value"
                        aria-label="Field value"
                        autoComplete="off"
                      />
                      {f.hidden && (
                        <button
                          type="button"
                          className="icon-btn"
                          title={revealed.has(f.id) ? 'Hide value' : 'Show value'}
                          aria-label={revealed.has(f.id) ? 'Hide value' : 'Show value'}
                          onClick={() => toggleReveal(f.id)}
                        >
                          {revealed.has(f.id) ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      )}
                    </div>
                    <label className={`secret-toggle ${f.hidden ? 'on' : ''}`}>
                      <span className="secret-label">Is this a secret?</span>
                      <input
                        type="checkbox"
                        role="switch"
                        checked={f.hidden}
                        onChange={(e) => setField(f.id, { hidden: e.target.checked })}
                      />
                      <span className="switch" aria-hidden />
                    </label>
                  </div>
                  <button type="button" className="icon-btn" title="Remove field" aria-label="Remove field" onClick={() => set('customFields', draft.customFields.filter((x) => x.id !== f.id))}>
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
              <button type="button" className="link-btn small extra-more" onClick={() => set('customFields', [...draft.customFields, { id: uid(), name: '', value: '', hidden: false }])}>
                <Plus size={14} /> Add another field
              </button>
            </div>
          </div>
        )}

        <div className="extra-add">
          {draft.websites.length === 0 && (
            <button type="button" className="add-pill" onClick={() => set('websites', ['https://'])}>
              <Plus size={14} /> Website
            </button>
          )}
          {!noteOpen && (
            <button type="button" className="add-pill" onClick={() => setNoteOpen(true)}>
              <Plus size={14} /> Note
            </button>
          )}
          {draft.customFields.length === 0 && (
            <button type="button" className="add-pill" onClick={() => set('customFields', [{ id: uid(), name: '', value: '', hidden: false }])}>
              <Plus size={14} /> Custom field
            </button>
          )}
        </div>

        <label className="field-label" htmlFor="pm-tag">Tags</label>
        <div className="tag-editor">
          {draft.tags.map((t) => (
            <span className="chip" key={t}>
              {t}
              <button type="button" aria-label={`Remove tag ${t}`} onClick={() => set('tags', draft.tags.filter((x) => x !== t))}>
                <X size={12} />
              </button>
            </span>
          ))}
          <input
            id="pm-tag"
            className="tag-input"
            list="pm-tag-options"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                addTag(tagInput);
              } else if (e.key === 'Backspace' && !tagInput && draft.tags.length) {
                set('tags', draft.tags.slice(0, -1));
              }
            }}
            onBlur={() => tagInput && addTag(tagInput)}
            placeholder={draft.tags.length ? '' : 'prod, db…'}
          />
          <datalist id="pm-tag-options">
            {allTags.filter((t) => !draft.tags.includes(t)).map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <button type="button" className="icon-btn" aria-label="Add tag" onClick={() => addTag(tagInput)}>
            <Plus size={16} />
          </button>
        </div>
      </div>

      <div className="editor-foot">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving…' : isNew ? 'Save' : 'Update'}
        </button>
      </div>
    </form>
  );
}
