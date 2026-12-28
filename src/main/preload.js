'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// The renderer gets exactly these calls and nothing else — no fs, no shell,
// no ipcRenderer. Every path it ever sees has already been vetted by main.
contextBridge.exposeInMainWorld('api', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),

  /** Whether Mica is behind the window, and the Windows accent colour. */
  windowLook: () => ipcRenderer.invoke('window:look'),
  onAccentChanged: (handler) => {
    const listener = (_event, accent) => handler(accent);
    ipcRenderer.on('window:accent', listener);
    return () => ipcRenderer.removeListener('window:accent', listener);
  },

  scan: () => ipcRenderer.invoke('scan:run'),
  onScanProgress: (handler) => {
    const listener = (_event, progress) => handler(progress);
    ipcRenderer.on('scan:progress', listener);
    return () => ipcRenderer.removeListener('scan:progress', listener);
  },

  /** Stock aircraft were named by a background lookup; a rescan will show them. */
  onScanImproved: (handler) => {
    const listener = (_event, count) => handler(count);
    ipcRenderer.on('scan:improved', listener);
    return () => ipcRenderer.removeListener('scan:improved', listener);
  },

  getArt: (aircraftId, options) => ipcRenderer.invoke('art:get', aircraftId, options),
  setArtOverride: (aircraftId) => ipcRenderer.invoke('art:setOverride', aircraftId),
  pasteArtOverride: (aircraftId) => ipcRenderer.invoke('art:pasteOverride', aircraftId),
  clearArtOverride: (aircraftId) => ipcRenderer.invoke('art:clearOverride', aircraftId),
  artSources: () => ipcRenderer.invoke('art:sources'),
  artCacheInfo: () => ipcRenderer.invoke('art:cacheInfo'),
  clearArtCache: () => ipcRenderer.invoke('art:clearCache'),

  /** Stock aircraft only: search for the right name, or set or clear one. */
  searchNames: (query) => ipcRenderer.invoke('names:search', query),
  correctName: (aircraftId, choice) => ipcRenderer.invoke('names:correct', aircraftId, choice),

  /** Yoke or stick, set by hand; null clears it. */
  setControl: (aircraftId, kind) => ipcRenderer.invoke('controls:set', aircraftId, kind),

  /** Fly: your airports with airline routes, the routes from one, and which of a package's airports have any. */
  flyAirports: () => ipcRenderer.invoke('fly:airports'),
  flyRoutes: (ident) => ipcRenderer.invoke('fly:routes', ident),
  flyRouted: (packageId) => ipcRenderer.invoke('fly:routed', packageId),

  /** One square of ground heights as PNG bytes, or null. */
  terrainTile: (z, x, y) => ipcRenderer.invoke('terrain:tile', z, x, y),
  terrainCacheInfo: () => ipcRenderer.invoke('terrain:cacheInfo'),
  clearTerrainCache: () => ipcRenderer.invoke('terrain:clearCache'),

  openPath: (target) => ipcRenderer.invoke('shell:openPath', target),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),

  listInstalls: () => ipcRenderer.invoke('installs:list'),
  addRoot: () => ipcRenderer.invoke('roots:add'),
  rootCandidates: () => ipcRenderer.invoke('roots:candidates'),
  removeRoot: (dir) => ipcRenderer.invoke('roots:remove', dir),
});
