# XecureAccess – Device Configuration

Desktop client (Electron + React + TypeScript) for the XecureAccess PAM platform.

| Tab | What it does |
| --- | --- |
| **Protocol** | Thick-client tools per protocol (RDP, SSH, Postgres, Oracle, MSSQL, MySQL, MongoDB). Configure / re-configure each client's executable path and launch arguments. |
| **Web Apps** | Register this device with a PAM server (server URL + secret key). |
| **Password Manager** | Requires sign-in with email + password. Each sign-in grants a **10-minute session** (a toast warns in the last minute); when it runs out the vault locks and asks for login again. First use creates the account and shows a one-time **recovery key**; **Forgot password?** resets the password with that key without losing items. After sign-in the vault dashboard opens directly; **New item** and **Import items** ( (CSV from 1Password, Bitwarden, LastPass, Proton Pass, Chrome/Edge, Firefox, KeePass; Bitwarden JSON; XecureAccess JSON) are in the sidebar. Three-pane vault (sidebar · list · detail) with All items, Favorites and per-tag views, search, sort by recent or name, a read-only detail view with reveal/copy, and an Edit mode for title (required), username/key name, password (generator), multi-line secret key, websites, note, custom fields (with an "Is this a secret?" toggle) and tags. Each tag has one of 7 pastel colors, shown in the sidebar, the item list (items without tags show just the title) and the item view; editing offers tags already in the vault. Tags are saved in the vault on their own: removing a tag from an item or deleting its last item keeps the tag; only the trash icon next to it in the sidebar deletes it (and removes it from every item). **Select** in the list header enables multi-select to favorite or delete several items at once. |

## Security model

- Vault items are encrypted with AES-256-GCM under a random data key. That key is stored twice, sealed with keys derived (scrypt, N=2^15) from the account password and from the recovery key, so either can unlock it and "Forgot password" can set a new password without re-encrypting items. The data key only exists in main-process memory while the vault is unlocked; failed attempts are progressively delayed. Neither the password nor the recovery key is stored.
- The 10-minute session is enforced in the main process: a timer wipes the data key at expiry, and every vault call also checks the clock (covers sleep/hibernate). For testing, `XA_SESSION_MS` shortens it in dev builds only.
- The account is local to this device (email is used as the sign-in identifier, not sent anywhere).
- That ciphertext, and the device secret key, are additionally encrypted with the OS keystore via Electron `safeStorage` (DPAPI on Windows, Keychain on macOS, libsecret on Linux) and stored in the app's user-data folder (`%APPDATA%\XecureAccess` on Windows). If OS encryption is unavailable, saving is refused rather than writing plain text.
- Losing both the password and the recovery key means the vault cannot be decrypted.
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
