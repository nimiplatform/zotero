import { installNimiElectronRuntimeBridge } from '@nimiplatform/kit/shell/electron/preload-cjs';
import { contextBridge, ipcRenderer } from 'electron';

installNimiElectronRuntimeBridge({ contextBridge, ipcRenderer });

contextBridge.exposeInMainWorld('zoteroNimiHost', {
  connect: (payload: {
    mode: 'local' | 'web';
    baseUrl: string;
    userId?: string;
    apiKey?: string;
  }) => ipcRenderer.invoke('zotero:connect', payload),
  disconnect: () => ipcRenderer.invoke('zotero:disconnect'),
  getConnection: () => ipcRenderer.invoke('zotero:get-connection'),
  testConnection: (payload: {
    mode: 'local' | 'web';
    baseUrl: string;
    userId?: string;
    apiKey?: string;
  }) => ipcRenderer.invoke('zotero:test-connection', payload),
});
