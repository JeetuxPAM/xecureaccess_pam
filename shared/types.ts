// Types shared between the Electron main process and the React renderer.

export interface CustomField {
  id: string;
  name: string;
  value: string;
  hidden: boolean;
}

/** Pastel colors a tag can be shown in. */
export const TAG_COLORS = ['slate', 'blue', 'green', 'yellow', 'orange', 'pink', 'purple'] as const;
export type TagColor = (typeof TAG_COLORS)[number];

/** Stable starting color for a tag that has none yet, so tags don't all look the same. */
export function defaultTagColor(tag: string): TagColor {
  let h = 0;
  for (const c of tag) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TAG_COLORS[h % TAG_COLORS.length];
}

/** Tags saved in the vault (tag name -> color). A tag stays until it is deleted, even with no items. */
export type SavedTags = Record<string, TagColor>;

export interface VaultEntry {
  id: string;
  title: string;
  username: string;
  password: string;
  secretKey: string;
  websites: string[];
  note: string;
  customFields: CustomField[];
  tags: string[];
  /** Color for each tag on this item (tag name -> color). Older items may not have it. */
  tagColors?: Record<string, TagColor>;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export type VaultEntryInput = Omit<VaultEntry, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };

export interface ClientConfig {
  executablePath: string;
  arguments: string;
  configuredAt: string;
}

/** protocolId -> clientId -> config */
export type ProtocolConfig = Record<string, Record<string, ClientConfig>>;

export interface DeviceRegistration {
  serverUrl: string;
  registered: boolean;
  registeredAt?: string;
}

export interface VaultStatus {
  /** A vault account (email + password) has been created on this device. */
  hasAccount: boolean;
  /** Email of the account, used to prefill the sign-in form. */
  email?: string;
  unlocked: boolean;
  /** Epoch ms when the current session ends and the vault locks itself (only while unlocked). */
  expiresAt?: number;
}

export interface AuthResult {
  status: VaultStatus;
  /**
   * Present when a new recovery key was generated (account creation, or upgrading an older vault).
   * It must be shown to the user once; it is never returned again.
   */
  recoveryKey?: string;
}

export interface XecureApi {
  vault: {
    status(): Promise<VaultStatus>;
    /** Create the vault account (existing items from older vault formats are migrated). */
    setup(email: string, password: string): Promise<AuthResult>;
    unlock(email: string, password: string): Promise<AuthResult>;
    /** Forgot password: set a new password using the recovery key shown at sign-up. */
    recover(email: string, recoveryKey: string, newPassword: string): Promise<AuthResult>;
    lock(): Promise<VaultStatus>;
    list(): Promise<VaultEntry[]>;
    save(entry: VaultEntryInput): Promise<VaultEntry>;
    importMany(entries: VaultEntryInput[]): Promise<VaultEntry[]>;
    remove(id: string): Promise<void>;
    setPinned(id: string, pinned: boolean): Promise<VaultEntry>;
    /** Saved tags with their colors, including tags no item uses right now. */
    tags(): Promise<SavedTags>;
    /** Delete a tag from the vault and remove it from every item. Returns all items. */
    deleteTag(tag: string): Promise<VaultEntry[]>;
    isEncrypted(): Promise<boolean>;
  };
  protocols: {
    get(): Promise<ProtocolConfig>;
    configure(protocolId: string, clientId: string, cfg: Omit<ClientConfig, 'configuredAt'>): Promise<ProtocolConfig>;
    browseExecutable(): Promise<string | null>;
  };
  device: {
    get(): Promise<DeviceRegistration>;
    register(serverUrl: string, secretKey: string): Promise<DeviceRegistration>;
  };
  clipboard: {
    /** Copies text and clears it after `clearAfterMs` if still unchanged. */
    copySecret(text: string, clearAfterMs?: number): Promise<void>;
  };
}
