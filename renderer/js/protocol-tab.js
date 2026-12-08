import { api, isElectron } from './api.js';
import { errorText, h, icon, mount, onEscape, toast } from './dom.js';

export const PROTOCOLS = [
  {
    id: 'rdp',
    name: 'RDP',
    fullName: 'Remote Desktop Protocol',
    icon: 'monitor',
    clients: [
      { id: 'mstsc', name: 'MSTSC', description: 'Microsoft Terminal Services Client - Built-in Windows Remote Desktop client', defaultPath: 'C:\\Windows\\System32\\mstsc.exe' },
      { id: 'remenia', name: 'Remenia', description: 'Remenia Remote Desktop client with advanced features and customization options' },
    ],
  },
  {
    id: 'ssh',
    name: 'SSH',
    fullName: 'Secure Shell',
    icon: 'square-terminal',
    clients: [
      { id: 'putty', name: 'PuTTY', description: 'Free SSH and Telnet client for Windows', defaultPath: 'C:\\Program Files\\PuTTY\\putty.exe' },
      { id: 'openssh', name: 'OpenSSH', description: 'OpenSSH client bundled with Windows', defaultPath: 'C:\\Windows\\System32\\OpenSSH\\ssh.exe' },
    ],
  },
  {
    id: 'postgres',
    name: 'Postgres',
    fullName: 'PostgreSQL',
    icon: 'database',
    clients: [
      { id: 'pgadmin', name: 'pgAdmin', description: 'Open-source administration and development platform for PostgreSQL' },
      { id: 'dbeaver', name: 'DBeaver', description: 'Universal database tool for developers and administrators' },
    ],
  },
  {
    id: 'oracle',
    name: 'Oracle',
    fullName: 'Oracle Database',
    icon: 'server',
    clients: [{ id: 'sqldeveloper', name: 'SQL Developer', description: 'Oracle SQL Developer IDE for Oracle Database' }],
  },
  {
    id: 'mssql',
    name: 'MSSQL',
    fullName: 'Microsoft SQL Server',
    icon: 'database',
    clients: [{ id: 'ssms', name: 'SSMS', description: 'SQL Server Management Studio' }],
  },
  {
    id: 'mysql',
    name: 'MySQL',
    fullName: 'MySQL',
    icon: 'database',
    clients: [{ id: 'workbench', name: 'MySQL Workbench', description: 'Visual tool for MySQL database architects and developers' }],
  },
  {
    id: 'mongodb',
    name: 'MongoDB',
    fullName: 'MongoDB',
    icon: 'leaf',
    clients: [{ id: 'compass', name: 'MongoDB Compass', description: 'The GUI for MongoDB' }],
  },
];

/** Thick-client tools: pick a protocol, then configure the executable for each of its clients. */
export function renderProtocolTab(root) {
  let selectedId = PROTOCOLS[0].id;
  let config = {};
  let closeDialog = null;

  const list = h('aside', { class: 'side-list' });
  const detail = h('section', { class: 'protocol-detail' });
  root.append(h('div', { class: 'page protocol-page' }, h('h1', { class: 'page-title' }, 'Thick-Client Tools'), h('div', { class: 'protocol-layout' }, list, detail)));

  const protocol = () => PROTOCOLS.find((p) => p.id === selectedId);

  function render() {
    mount(
      list,
      PROTOCOLS.map((p) =>
        h(
          'button',
          { type: 'button', class: ['side-item', p.id === selectedId && 'active'], onClick: () => ((selectedId = p.id), render()) },
          icon(p.icon, 18, { strokeWidth: 1.6 }),
          h('span', { class: 'side-name' }, p.name),
          h('span', { class: 'side-meta' }, `${p.clients.length} ${p.clients.length === 1 ? 'agent' : 'agents'}`),
        ),
      ),
    );
    const p = protocol();
    mount(
      detail,
      h('h2', {}, p.name),
      h('p', { class: 'muted' }, p.fullName),
      h(
        'div',
        { class: 'client-grid' },
        p.clients.map((c) => {
          const active = Boolean(config[p.id]?.[c.id]);
          return h(
            'div',
            { class: 'card client-card' },
            h(
              'div',
              { class: 'client-head' },
              h('span', { class: 'client-logo' }, c.name.charAt(0)),
              h('strong', { title: c.name }, c.name),
              h('span', { class: ['badge', active ? 'badge-green' : 'badge-gray'] }, active ? 'Active' : 'Not Configured'),
            ),
            h('p', { class: 'muted small' }, c.description),
            h('button', { type: 'button', class: 'btn btn-primary btn-block', onClick: () => openDialog(p, c) }, active ? 'Re-configure' : 'Configure'),
          );
        }),
      ),
    );
  }

  function openDialog(p, client) {
    const initial = config[p.id]?.[client.id];
    const pathInput = h('input', { id: 'exe', class: 'input', value: initial?.executablePath ?? client.defaultPath ?? '', placeholder: 'C:\\Program Files\\...', autofocus: true });
    const argsInput = h('input', { id: 'args', class: 'input', value: initial?.arguments ?? '', placeholder: 'e.g. /f /admin' });
    const saveBtn = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Save');
    const syncSave = () => (saveBtn.disabled = !pathInput.value.trim());
    pathInput.addEventListener('input', syncSave);
    syncSave();

    const form = h(
      'form',
      {
        class: 'card modal',
        onSubmit: async (e) => {
          e.preventDefault();
          const path = pathInput.value.trim();
          if (!path) return;
          try {
            config = await api.protocols.configure(p.id, client.id, { executablePath: path, arguments: argsInput.value.trim() });
            toast(`${client.name} configured`, 'success');
            close();
            render();
          } catch (err) {
            toast(errorText(err), 'error');
          }
        },
      },
      h(
        'div',
        { class: 'modal-head' },
        h('div', {}, h('h3', {}, `Configure ${client.name}`), h('p', { class: 'muted small' }, p.fullName)),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onClick: () => close() }, icon('x', 18)),
      ),
      h('label', { class: 'field-label', for: 'exe' }, 'Executable path'),
      h(
        'div',
        { class: 'input-row' },
        pathInput,
        isElectron &&
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost',
              onClick: async () => {
                const picked = await api.protocols.browseExecutable();
                if (picked) {
                  pathInput.value = picked;
                  syncSave();
                }
              },
            },
            icon('folder-open', 16),
            ' Browse',
          ),
      ),
      h('label', { class: 'field-label', for: 'args' }, 'Launch arguments (optional)'),
      argsInput,
      h('div', { class: 'modal-actions' }, h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => close() }, 'Cancel'), saveBtn),
    );
    const backdrop = h('div', { class: 'modal-backdrop', onMousedown: (e) => e.target === e.currentTarget && close() }, form);
    const offEscape = onEscape(() => close());
    function close() {
      offEscape();
      backdrop.remove();
      closeDialog = null;
    }
    closeDialog?.();
    closeDialog = close;
    root.append(backdrop);
    pathInput.focus();
  }

  render();
  api.protocols
    .get()
    .then((c) => {
      config = c;
      render();
    })
    .catch((e) => toast(errorText(e), 'error'));

  return () => closeDialog?.();
}
