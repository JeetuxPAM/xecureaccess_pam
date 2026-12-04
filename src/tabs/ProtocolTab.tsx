import { useEffect, useState } from 'react';
import { FolderOpen, X } from 'lucide-react';
import type { ProtocolConfig } from '../../shared/types';
import { api, isElectron } from '../api';
import { errorText, useToast } from '../components/Toast';
import { PROTOCOLS, type ClientDef, type ProtocolDef } from './protocols';

export default function ProtocolTab() {
  const toast = useToast();
  const [selectedId, setSelectedId] = useState(PROTOCOLS[0].id);
  const [config, setConfig] = useState<ProtocolConfig>({});
  const [editing, setEditing] = useState<ClientDef | null>(null);

  useEffect(() => {
    api.protocols.get().then(setConfig).catch((e) => toast(errorText(e), 'error'));
  }, [toast]);

  const protocol = PROTOCOLS.find((p) => p.id === selectedId)!;

  return (
    <div className="page protocol-page">
      <h1 className="page-title">Thick-Client Tools</h1>
      <div className="protocol-layout">
        <aside className="side-list">
          {PROTOCOLS.map((p) => {
            const Icon = p.icon;
            const n = p.clients.length;
            return (
              <button
                key={p.id}
                className={`side-item ${p.id === selectedId ? 'active' : ''}`}
                onClick={() => setSelectedId(p.id)}
              >
                <Icon size={18} strokeWidth={1.6} />
                <span className="side-name">{p.name}</span>
                <span className="side-meta">
                  {n} {n === 1 ? 'agent' : 'agents'}
                </span>
              </button>
            );
          })}
        </aside>

        <section className="protocol-detail">
          <h2>{protocol.name}</h2>
          <p className="muted">{protocol.fullName}</p>
          <div className="client-grid">
            {protocol.clients.map((c) => {
              const active = Boolean(config[protocol.id]?.[c.id]);
              return (
                <div key={c.id} className="card client-card">
                  <div className="client-head">
                    <span className="client-logo">{c.name.charAt(0)}</span>
                    <strong title={c.name}>{c.name}</strong>
                    <span className={`badge ${active ? 'badge-green' : 'badge-gray'}`}>
                      {active ? 'Active' : 'Not Configured'}
                    </span>
                  </div>
                  <p className="muted small">{c.description}</p>
                  <button className="btn btn-primary btn-block" onClick={() => setEditing(c)}>
                    {active ? 'Re-configure' : 'Configure'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {editing && (
        <ConfigureDialog
          protocol={protocol}
          client={editing}
          initial={config[protocol.id]?.[editing.id]}
          onClose={() => setEditing(null)}
          onSave={async (executablePath, args) => {
            try {
              setConfig(await api.protocols.configure(protocol.id, editing.id, { executablePath, arguments: args }));
              toast(`${editing.name} configured`, 'success');
              setEditing(null);
            } catch (e) {
              toast(errorText(e), 'error');
            }
          }}
        />
      )}
    </div>
  );
}

function ConfigureDialog(props: {
  protocol: ProtocolDef;
  client: ClientDef;
  initial?: { executablePath: string; arguments: string };
  onClose(): void;
  onSave(path: string, args: string): void;
}) {
  const { protocol, client, initial } = props;
  const [path, setPath] = useState(initial?.executablePath ?? client.defaultPath ?? '');
  const [args, setArgs] = useState(initial?.arguments ?? '');

  const { onClose } = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <form
        className="card modal"
        onSubmit={(e) => {
          e.preventDefault();
          if (path.trim()) props.onSave(path.trim(), args.trim());
        }}
      >
        <div className="modal-head">
          <div>
            <h3>Configure {client.name}</h3>
            <p className="muted small">{protocol.fullName}</p>
          </div>
          <button type="button" className="icon-btn" aria-label="Close" onClick={props.onClose}>
            <X size={18} />
          </button>
        </div>
        <label className="field-label" htmlFor="exe">Executable path</label>
        <div className="input-row">
          <input id="exe" className="input" value={path} onChange={(e) => setPath(e.target.value)} placeholder="C:\\Program Files\\..." autoFocus />
          {isElectron && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={async () => {
                const p = await api.protocols.browseExecutable();
                if (p) setPath(p);
              }}
            >
              <FolderOpen size={16} /> Browse
            </button>
          )}
        </div>
        <label className="field-label" htmlFor="args">Launch arguments (optional)</label>
        <input id="args" className="input" value={args} onChange={(e) => setArgs(e.target.value)} placeholder="e.g. /f /admin" />
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={props.onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={!path.trim()}>Save</button>
        </div>
      </form>
    </div>
  );
}
