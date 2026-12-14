import { contextBridge, ipcRenderer } from 'electron';

// Narrow preload bridge for the floating desktop companion window.
// Only exposes state subscription and explicit companion UI actions.
contextBridge.exposeInMainWorld('__OPENCHAMBER_COMPANION__', {
  gesture: (value) => ipcRenderer.send('openchamber:companion-gesture', value),
  onScale: (listener) => {
    const handler = (_event, value) => listener(value);
    ipcRenderer.on('openchamber:companion-scale', handler);
    return () => ipcRenderer.removeListener('openchamber:companion-scale', handler);
  },
  onSprites: (listener) => {
    const handler = (_event, payload) => listener(payload);
    ipcRenderer.on('openchamber:companion-sprites', handler);
    return () => ipcRenderer.removeListener('openchamber:companion-sprites', handler);
  },
  onState: (listener) => {
    const handler = (_event, payload) => {
      listener(payload);
    };
    ipcRenderer.on('openchamber:companion-state', handler);
    return () => {
      ipcRenderer.removeListener('openchamber:companion-state', handler);
    };
  },
  ready: () => {
    ipcRenderer.send('openchamber:companion-ready');
  },
  sendAction: (action) => {
    ipcRenderer.send('openchamber:companion-action', action);
  },
});
