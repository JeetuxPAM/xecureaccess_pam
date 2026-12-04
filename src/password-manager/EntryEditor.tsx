import { useEffect, useState } from 'react';
import { Check, Eye, EyeOff, Globe, ListPlus, Plus, RefreshCw, Star, StickyNote, Tag, Trash2, X } from 'lucide-react';
import type { CustomField, VaultEntry, VaultEntryInput } from '../../shared/types';
import PasswordGenerator from './PasswordGenerator';
import SecretField from './SecretField';
import { colorOf, TAG_COLOR_LABELS, TAG_COLORS, type TagColor } from './tags';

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
  tagColors: { ...e.tagColors },
  pinned: e.pinned,
});

const uid = () => crypto.randomUUID();

interface Props {
  draft: VaultEntryInput;
  /** Every tag in the vault and its current color. */
  tagColors: Record<string, TagColor>;
  saving: boolean;
  onChange(d: VaultEntryInput): void;
  onSave(): void;
  onCancel(): void;
  onDelete?(): void;
}

export default function EntryEditor({ draft, tagColors, saving, onChange, onSave, onCancel, onDelete }: Props) {
  const isNew = !draft.id;
  const [noteOpen, setNoteOpen] = useState(Boolean(draft.note));
  const [titleTouched, setTitleTouched] = useState(false);
  const [generating, setGenerating] = useState(false);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.id]);

  const set = <K extends keyof VaultEntryInput>(k: K, v: VaultEntryInput[K]) => onChange({ ...draft, [k]: v });
  const setField = (id: string, patch: Partial<CustomField>) =>
    set('customFields', draft.customFields.map((f) => (f.id === id ? { ...f, ...patch } : f)));

  const key = (t: string) => t.trim().toLowerCase();
  const tagColorFor = (t: string): TagColor => draft.tagColors?.[key(t)] ?? colorOf(tagColors, key(t));
  const setTagColor = (t: string, c: TagColor) => set('tagColors', { ...draft.tagColors, [key(t)]: c });
  const renameTag = (i: number, name: string) => {
    // Keep the color chosen for this row when its name changes.
    const color = tagColorFor(draft.tags[i]);
    onChange({ ...draft, tags: draft.tags.map((t, j) => (j === i ? name : t)), tagColors: { ...draft.tagColors, [key(name)]: color } });
  };
  const addTag = (t: string) => {
    if (!draft.tags.map(key).includes(key(t))) set('tags', [...draft.tags.filter((x) => x.trim()), t]);
  };
  const unusedTags = Object.keys(tagColors)
    .filter((t) => !draft.tags.map(key).includes(t))
    .sort();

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
            <button type="button" className="icon-btn" title="Generate password" aria-label="Generate password" onClick={() => setGenerating(true)}>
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
                  <div className="custom-name">
                    <input className="input" value={f.name} onChange={(e) => setField(f.id, { name: e.target.value })} placeholder="e.g. Port" aria-label="Field name" autoFocus={!f.name && !f.value} />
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

        <div className="extra-card">
          <div className="extra-head">
            <Tag size={15} />
            <span>Tags</span>
          </div>
          <div className="extra-body">
            {draft.tags.length > 0 && (
              <>
                <div className="tag-head" aria-hidden>
                  <span>Name</span>
                  <span>Color</span>
                </div>
                {draft.tags.map((t, i) => {
                  const color = tagColorFor(t);
                  return (
                    <div className="tag-row" key={i}>
                      <input
                        className="input"
                        value={t}
                        onChange={(e) => renameTag(i, e.target.value)}
                        placeholder="e.g. prod"
                        aria-label="Tag name"
                        autoFocus={!t}
                      />
                      <div className="swatches" role="radiogroup" aria-label={`Color for ${t || 'tag'}`}>
                        {TAG_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            role="radio"
                            aria-checked={color === c}
                            aria-label={TAG_COLOR_LABELS[c]}
                            title={TAG_COLOR_LABELS[c]}
                            className={`swatch tc-${c} ${color === c ? 'on' : ''}`}
                            onClick={() => setTagColor(t, c)}
                          >
                            {color === c && <Check size={11} strokeWidth={3} />}
                          </button>
                        ))}
                      </div>
                      <button type="button" className="icon-btn" title="Remove tag" aria-label="Remove tag" onClick={() => set('tags', draft.tags.filter((_, j) => j !== i))}>
                        <Trash2 size={15} />
                      </button>
                    </div>
                  );
                })}
              </>
            )}

            {unusedTags.length > 0 && (
              <div className="tag-existing">
                <span className="tag-existing-label">Existing tags</span>
                <div className="tag-existing-list">
                  {unusedTags.map((t) => (
                    <button key={t} type="button" className={`tag-chip tc-${colorOf(tagColors, t)}`} onClick={() => addTag(t)} title={`Add ${t}`}>
                      <Plus size={11} /> {t}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button type="button" className="link-btn small extra-more" onClick={() => set('tags', [...draft.tags, ''])}>
              <Plus size={14} /> {draft.tags.length ? 'Add another tag' : 'Add a tag'}
            </button>
          </div>
        </div>
      </div>

      <div className="editor-foot">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving…' : isNew ? 'Save' : 'Update'}
        </button>
      </div>

      {generating && (
        <PasswordGenerator
          onClose={() => setGenerating(false)}
          onUse={(pw) => {
            set('password', pw);
            setGenerating(false);
          }}
        />
      )}
    </form>
  );
}
