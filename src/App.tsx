import { useState } from 'react';
import { ToastProvider } from './components/Toast';
import ProtocolTab from './tabs/ProtocolTab';
import WebAppsTab from './tabs/WebAppsTab';
import PasswordManager from './password-manager/PasswordManager';

const TABS = [
  { id: 'protocol', label: 'Protocol' },
  { id: 'webapps', label: 'Web Apps' },
  { id: 'passwords', label: 'Password Manager' },
] as const;

type TabId = (typeof TABS)[number]['id'];

export default function App() {
  const [tab, setTab] = useState<TabId>('protocol');

  return (
    <ToastProvider>
      <div className="app">
        <nav className="tabs" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              className={`tab ${tab === t.id ? 'active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <main className="content">
          {tab === 'protocol' && <ProtocolTab />}
          {tab === 'webapps' && <WebAppsTab />}
          {tab === 'passwords' && <PasswordManager />}
        </main>
      </div>
    </ToastProvider>
  );
}
