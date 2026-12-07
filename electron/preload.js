'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const listeners = new Map();

contextBridge.exposeInMainWorld('superstar', {
  getInfo: () => ipcRenderer.invoke('app:info'),
  restartBackend: () => ipcRenderer.invoke('backend:restart'),
  getBackendLog: () => ipcRenderer.invoke('backend:log'),

  getCredentials: () => ipcRenderer.invoke('credentials:get'),
  saveCredentials: (payload) => ipcRenderer.invoke('credentials:save', payload),
  clearCredentials: () => ipcRenderer.invoke('credentials:clear'),

  minimize: () => ipcRenderer.invoke('window:minimize'),
  maximize: () => ipcRenderer.invoke('window:maximize'),
  close: () => ipcRenderer.invoke('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),

  openDataDir: () => ipcRenderer.invoke('app:open-data-dir'),
  openLog: () => ipcRenderer.invoke('app:open-log'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  showMessage: (payload) => ipcRenderer.invoke('app:show-message', payload),

  onBackendEvent: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('backend:event', handler);
    listeners.set(callback, handler);
    return () => {
      ipcRenderer.removeListener('backend:event', handler);
      listeners.delete(callback);
    };
  },
});