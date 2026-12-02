'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const inv = (ch) => (...args) => ipcRenderer.invoke(ch, ...args);

contextBridge.exposeInMainWorld('desktop', {
  appInfo: inv('app:info'),
  confirmClose: inv('app:confirm-close'),
  readSettings: inv('settings:read'),
  writeSettings: inv('settings:write'),
  readSymbols: inv('symbols:read'),
  writeSymbols: inv('symbols:write'),
  openProjectDialog: inv('project:open-dialog'),
  saveProjectDialog: inv('project:save-dialog'),
  openProject: inv('project:open'),
  saveProject: inv('project:save'),
  closeProject: inv('project:close'),
  lockInfo: inv('project:lock-info'),
  recentProjects: inv('project:recent'),
  pickFile: inv('file:pick'),
  exportPdf: inv('pdf:export'),
  aiDetect: inv('ai:detect'),
  on: (channel, fn) => {
    const allowed = ['app:request-close', 'app:open-file', 'project:lock-lost'];
    if (!allowed.includes(channel)) return;
    ipcRenderer.on(channel, (_e, ...args) => fn(...args));
  },
});
