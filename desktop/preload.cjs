const { contextBridge, ipcRenderer, webUtils } = require('electron');

/**
 * The page's doors into the desktop shell: app updates, and a folder picker.
 *
 * The window stays sandboxed with no Node. These calls are all the page
 * can reach, and each one only asks the main process to act on the updater it
 * already owns. Browser and Docker builds have no preload, so
 * `window.dhvaniUpdates` is simply absent there and the UI hides itself.
 */
if(process.platform==='win32')contextBridge.exposeInMainWorld('dhvaniVst',{
 choose:()=>ipcRenderer.invoke('audio:choose-vst3'),
 render:(id,bytes,wet)=>ipcRenderer.invoke('audio:render-vst3',id,bytes,wet)
})
contextBridge.exposeInMainWorld('dhvaniUpdates', {
  getState: () => ipcRenderer.invoke('updates:get-state'),
  check: () => ipcRenderer.invoke('updates:check'),
  download: () => ipcRenderer.invoke('updates:download'),
  install: () => ipcRenderer.invoke('updates:install'),
  /** Windows: while a restart waits for a newer version, 'open' the one that is ready or 'later'. */
  restartChoice: (choice) => ipcRenderer.invoke('updates:restart-choice', choice),
  /** Windows: back to the version before the last update, while it is kept. */
  goBack: () => ipcRenderer.invoke('updates:go-back'),
  /** Builds that cannot install: show the downloaded new version in its folder. */
  showDownload: () => ipcRenderer.invoke('updates:show-download'),
  /** Calls back with every state change; returns the unsubscribe. */
  onState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('updates:state', listener);
    return () => ipcRenderer.removeListener('updates:state', listener);
  },
  /** The Help menu's "Check for Updates…" asks the page to open its window. */
  onOpenRequest: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('updates:open', listener);
    return () => ipcRenderer.removeListener('updates:open', listener);
  },
});

/** Export for DaVinci: picks a folder with the system dialog. Returns its path, or null. */
contextBridge.exposeInMainWorld('dhvaniFiles', {
  platform: process.platform,
  pickFolder: (start) => ipcRenderer.invoke('files:pick-folder', start),
  /** Export MP4: the Save dialog. Returns the path picked, or null. */
  pickSave: (options) => ipcRenderer.invoke('files:pick-save', options),
  /**
   * Where a file the user picked or dropped is on this computer, so its sound
   * is read there instead of uploaded (services/readByPath.ts). Null for a
   * file made in the page, or where Electron cannot say.
   */
  pathOf: (file) => {
    try {
      return webUtils?.getPathForFile(file) || null;
    } catch {
      return null;
    }
  },
});

/** App size: the window's zoom, kept across restarts. Calls back when View → Zoom changes it. */
contextBridge.exposeInMainWorld('dhvaniView', {
  getZoom: () => ipcRenderer.invoke('view:get-zoom'),
  setZoom: (factor) => ipcRenderer.invoke('view:set-zoom', factor),
  onZoom: (callback) => {
    const listener = (_event, factor) => callback(factor);
    ipcRenderer.on('view:zoom', listener);
    return () => ipcRenderer.removeListener('view:zoom', listener);
  },
});

/** Use from AI apps: the dhvani MCP server in Claude Desktop, Antigravity, Codex and Cursor. */
contextBridge.exposeInMainWorld('dhvaniAiApps', {
  list: () => ipcRenderer.invoke('ai-apps:list'),
  connect: (id) => ipcRenderer.invoke('ai-apps:connect', id),
  disconnect: (id) => ipcRenderer.invoke('ai-apps:disconnect', id),
  showFile: (file) => ipcRenderer.invoke('ai-apps:show-file', file),
});
