// Types shared between the Electron main process and the React renderer.

export interface CustomField {
  id: string;
  name: string;
  value: string;
  hidden: boolean;
}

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
  /** A master password has been set up for this device's vault. */
  hasMaster: boolean;
  unlocked: boolean;
}

export interface XecureApi {
  vault: {
    status(): Promise<VaultStatus>;
    /** First-time setup: create the master password (existing items, if any, are migrated). */
    setup(masterPassword: string): Promise<VaultStatus>;
    unlock(masterPassword: string): Promise<VaultStatus>;
    lock(): Promise<VaultStatus>;
    list(): Promise<VaultEntry[]>;
    save(entry: VaultEntryInput): Promise<VaultEntry>;
    importMany(entries: VaultEntryInput[]): Promise<VaultEntry[]>;
    remove(id: string): Promise<void>;
    setPinned(id: string, pinned: boolean): Promise<VaultEntry>;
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
