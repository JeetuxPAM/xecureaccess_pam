# XecureAccess – Device Configuration

Desktop client (Electron + React + TypeScript) for the XecureAccess PAM platform.

| Tab | What it does |
| --- | --- |
| **Protocol** | Thick-client tools per protocol (RDP, SSH, Postgres, Oracle, MSSQL, MySQL, MongoDB). Configure / re-configure each client's executable path and launch arguments. |
| **Web Apps** | Register this device with a PAM server (server URL + secret key). |
| **Password Manager** | Three-pane vault (sidebar · list · detail): All items, Favorites, Needs attention (weak/reused passwords) and per-tag views; search; sort by recent or name; read-only detail view with reveal/copy and an Edit mode for title (required), username/key name, password (generator), multi-line secret key, websites, note, custom fields (with hide) and tags. |

## Security model

- Vault items and the device secret key are encrypted at rest with the OS keystore via Electron `safeStorage` (DPAPI on Windows, Keychain on macOS, libsecret on Linux) and stored in the app's user-data folder (`%APPDATA%\XecureAccess` on Windows). If OS encryption is unavailable, saving is refused rather than writing plain text.
- Renderer runs with `contextIsolation`, `sandbox` and no Node integration; it talks to the main process only through the typed bridge in `electron/preload.ts`.
- Copied secrets are cleared from the clipboard after 30 seconds if unchanged.
- The packaged app ships with a strict Content-Security-Policy.

## Development

```bash
npm install
npm run dev        # Vite + Electron with hot reload
npm run dev:web    # renderer only in a browser (uses an UNENCRYPTED localStorage mock)
npm run typecheck
npm run build      # renderer -> dist/, main -> dist-electron/
npm start          # run the built app
npm run dist       # Windows installer via electron-builder
```

## Layout

```
electron/   main process: window, IPC handlers, encrypted JSON store, vault
shared/     types shared by main and renderer
src/        React renderer
  tabs/               Protocol and Web Apps tabs
  password-manager/   Password Manager tab, editor, secret field
```

## Known gaps

- **Device registration** currently validates the URL, checks the server is reachable, and stores the config locally. It does not yet call a PAM registration endpoint – see the `TODO` in `electron/main.ts`.
- Vault is local to this device; there is no sync with the PAM server yet.
