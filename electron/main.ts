import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron';
import path from 'node:path';
import type { ClientConfig, DeviceRegistration, ProtocolConfig, VaultEntryInput } from '../shared/types';
import { encrypt, isEncryptionAvailable, readJson, writeJson } from './store';
import { vault } from './vault';

// Set by `npm run dev`: load the renderer from the local dev server instead of the renderer/ folder.
const DEV_URL = process.env.DEV_SERVER_URL;
let win: BrowserWindow | null = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    title: 'XecureAccess - Device Configuration',
    backgroundColor: '#f4f6fa',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Open external links in the default browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!DEV_URL || !url.startsWith(DEV_URL)) e.preventDefault();
  });

  if (DEV_URL) void win.loadURL(DEV_URL);
  else void win.loadFile(path.join(__dirname, '..', '..', 'renderer', 'index.html'));
}

/* ---------- Password manager ---------- */
ipcMain.handle('vault:status', () => vault.status());
ipcMain.handle('vault:setup', (_e, email: string, pw: string) => vault.setup(email, pw));
ipcMain.handle('vault:unlock', (_e, email: string, pw: string) => vault.unlock(email, pw));
ipcMain.handle('vault:recover', (_e, email: string, key: string, pw: string) => vault.recover(email, key, pw));
ipcMain.handle('vault:lock', () => vault.lock());
ipcMain.handle('vault:list', () => vault.list());
ipcMain.handle('vault:save', (_e, entry: VaultEntryInput) => vault.save(entry));
ipcMain.handle('vault:importMany', (_e, entries: VaultEntryInput[]) => vault.importMany(entries));
ipcMain.handle('vault:remove', (_e, id: string) => vault.remove(id));
ipcMain.handle('vault:setPinned', (_e, id: string, pinned: boolean) => vault.setPinned(id, pinned));
ipcMain.handle('vault:tags', () => vault.tags());
ipcMain.handle('vault:deleteTag', (_e, tag: string) => vault.deleteTag(tag));
ipcMain.handle('vault:isEncrypted', () => isEncryptionAvailable());

/* ---------- Thick-client protocol tools ---------- */
const PROTOCOLS_FILE = 'protocols.json';
ipcMain.handle('protocols:get', () => readJson<ProtocolConfig>(PROTOCOLS_FILE, {}));
ipcMain.handle(
  'protocols:configure',
  (_e, protocolId: string, clientId: string, cfg: Omit<ClientConfig, 'configuredAt'>) => {
    const all = readJson<ProtocolConfig>(PROTOCOLS_FILE, {});
    all[protocolId] = {
      ...(all[protocolId] ?? {}),
      [clientId]: { executablePath: cfg.executablePath, arguments: cfg.arguments, configuredAt: new Date().toISOString() },
    };
    writeJson(PROTOCOLS_FILE, all);
    return all;
  },
);
ipcMain.handle('protocols:browse', async () => {
  const opts: Electron.OpenDialogOptions = {
    title: 'Select client executable',
    properties: ['openFile'],
    filters: process.platform === 'win32' ? [{ name: 'Executables', extensions: ['exe'] }] : [],
  };
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  return res.canceled ? null : res.filePaths[0];
});

/* ---------- Device registration (Web Apps) ---------- */
const DEVICE_FILE = 'device.json';
type DeviceFile = DeviceRegistration & { secretKey?: string };

function publicDevice(d: DeviceFile): DeviceRegistration {
  return { serverUrl: d.serverUrl, registered: d.registered, registeredAt: d.registeredAt };
}

ipcMain.handle('device:get', () => publicDevice(readJson<DeviceFile>(DEVICE_FILE, { serverUrl: '', registered: false })));
ipcMain.handle('device:register', async (_e, serverUrl: string, secretKey: string): Promise<DeviceRegistration> => {
  let url: URL;
  try {
    url = new URL(serverUrl.trim());
  } catch {
    throw new Error('Enter a valid PAM server URL.');
  }
  if (url.protocol !== 'https:') throw new Error('PAM server URL must use https://');
  if (!secretKey.trim()) throw new Error('Secret key is required.');

  // Reachability check only.
  // TODO: call the PAM server's device-registration endpoint with the secret key once that API is defined.
  try {
    await fetch(url.origin, { method: 'HEAD', signal: AbortSignal.timeout(8000) });
  } catch {
    throw new Error(`Could not reach ${url.origin}. Check the URL and your network.`);
  }

  const record: DeviceFile = {
    serverUrl: url.origin,
    registered: true,
    registeredAt: new Date().toISOString(),
    secretKey: await encrypt(secretKey.trim()),
  };
  writeJson(DEVICE_FILE, record);
  return publicDevice(record);
});

/* ---------- Clipboard with auto-clear ---------- */
ipcMain.handle('clipboard:copySecret', (_e, text: string, clearAfterMs = 30_000) => {
  clipboard.writeText(text);
  setTimeout(async () => {
    if ((await clipboard.readText()) === text) clipboard.clear();
  }, clearAfterMs);
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
