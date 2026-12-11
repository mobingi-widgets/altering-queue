'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('alteringQueue', {
  send: (action, value) => ipcRenderer.send('queue-ui', action, value),
  subscribe: (receive) => ipcRenderer.on('queue-state', (_event, state) => receive(state)),
});
contextBridge.exposeInMainWorld('widget', {
  ui: (action, value) => ipcRenderer.send('ui', action, value),
  onFeed: (receive) => ipcRenderer.on('queue-state', (_event, state) => receive(state)),
});
