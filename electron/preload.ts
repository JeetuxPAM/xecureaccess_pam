import { contextBridge, ipcRenderer } from 'electron';
import type { XecureApi } from '../shared/types';

const api: XecureApi = {
  vault: {
    list: () => ipcRenderer.invoke('vault:list'),
    save: (entry) => ipcRenderer.invoke('vault:save', entry),
    remove: (id) => ipcRenderer.invoke('vault:remove', id),
    setPinned: (id, pinned) => ipcRenderer.invoke('vault:setPinned', id, pinned),
    isEncrypted: () => ipcRenderer.invoke('vault:isEncrypted'),
  },
  protocols: {
    get: () => ipcRenderer.invoke('protocols:get'),
    configure: (protocolId, clientId, cfg) => ipcRenderer.invoke('protocols:configure', protocolId, clientId, cfg),
    browseExecutable: () => ipcRenderer.invoke('protocols:browse'),
  },
  device: {
    get: () => ipcRenderer.invoke('device:get'),
    register: (url, key) => ipcRenderer.invoke('device:register', url, key),
  },
  clipboard: {
    copySecret: (text, ms) => ipcRenderer.invoke('clipboard:copySecret', text, ms),
  },
};

contextBridge.exposeInMainWorld('xecure', api);
