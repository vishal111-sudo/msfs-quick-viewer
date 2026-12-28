'use strict';

const path = require('node:path');
const fsp = require('node:fs/promises');
const { pathToFileURL } = require('node:url');

const { app, BrowserWindow, Menu, clipboard, dialog, ipcMain, nativeTheme, net, protocol, shell, systemPreferences } = require('electron');

const { scanAll, listInstalls } = require('./scanner');
const { identifySlugs, readIdentified, searchAircraft, entryForItem } = require('./identify');
const { readCorrections, saveCorrection } = require('./corrections');
const { overlayFor, supportsMica } = require('./window-look');
const { readControlChoices, saveControlChoice } = require('./controls');
const { enginesFor, readEngines } = require('./stockengines');
const { resolvePackagesRoot, candidateLocations } = require('./roots');
const { JsonStore, DEFAULT_SETTINGS } = require('./store');
const { ArtCache } = require('./art');
const { FlyDesk } = require('./flydesk');
const { loadRoutes } = require('./routes');
const { TerrainCache } = require('./terrain');
const { listSources, DEFAULT_SOURCE } = require('./art-sources');

const IMAGE_SCHEME = 'msfsart';

// Images live outside the app bundle (inside the sim's package folders and in
// userData), so they are served through a custom scheme rather than file://,
// and only from directories we explicitly allow.
protocol.registerSchemesAsPrivileged([
  {
    scheme: IMAGE_SCHEME,
    privileges: { secure: true, supportFetchAPI: true, stream: true, bypassCSP: false },
  },
]);

let mainWindow = null;
let settings = null;
let terrain = null;
let artCache = null;
/** Most recent scan result, kept so IPC handlers can resolve aircraft by id. */
let lastScan = null;
let desk = null;
/** Directories the image protocol is allowed to read from. */
const allowedRoots = new Set();

function allowRoot(dir) {
  if (dir) allowedRoots.add(path.resolve(dir).toLowerCase());
}

function isAllowedImagePath(target) {
  const resolved = path.resolve(target).toLowerCase();
  for (const root of allowedRoots) {
    if (resolved === root || resolved.startsWith(root + path.sep)) return true;
  }
  return false;
}

function encodeImagePath(filePath) {
  return `${IMAGE_SCHEME}://img/${Buffer.from(filePath, 'utf8').toString('base64url')}`;
}

function decodeImagePath(url) {
  const encoded = new URL(url).pathname.replace(/^\/+/, '');
  return Buffer.from(encoded, 'base64url').toString('utf8');
}

function registerImageProtocol() {
  protocol.handle(IMAGE_SCHEME, async (request) => {
    let filePath;
    try {
      filePath = decodeImagePath(request.url);
    } catch {
      return new Response('bad request', { status: 400 });
    }
    if (!isAllowedImagePath(filePath)) return new Response('forbidden', { status: 403 });
    try {
      return await net.fetch(pathToFileURL(filePath).toString());
    } catch {
      return new Response('not found', { status: 404 });
    }
  });
}

/**
 * Attach a servable image URL to every aircraft and livery in a scan result,
 * and resolve already-cached artwork up front.
 *
 * Artwork is fetched once and kept on disk, so on every later launch this
 * fills the grid straight from the cache with no network access and no
 * per-card round trip to the main process.
 */
async function decorateScan(result) {
  for (const install of result.installs) allowRoot(install.packagesRoot);

  let cachedArt = 0;
  for (const aircraft of result.aircraft) {
    aircraft.thumbnailUrl = aircraft.thumbnail ? encodeImagePath(aircraft.thumbnail) : null;
    for (const livery of aircraft.liveries) {
      livery.thumbnailUrl = livery.thumbnail ? encodeImagePath(livery.thumbnail) : null;
    }

    // A thumbnail the user chose outranks even the add-on's own artwork —
    // they asked for that picture specifically.
    const override = await artCache.findOverride(aircraft.id);
    if (override) {
      aircraft.art = { url: encodeImagePath(override), origin: 'override' };
      cachedArt += 1;
      continue;
    }

    // Otherwise the add-on's own thumbnail always wins over anything fetched.
    if (aircraft.thumbnailUrl) continue;

    const cached = await artCache.lookupCached(aircraft.id);
    if (!cached) continue;

    aircraft.art = {
      url: encodeImagePath(cached.file),
      origin: cached.origin,
      pageTitle: cached.pageTitle,
      pageUrl: cached.pageUrl,
      description: cached.description,
      attribution: cached.attribution,
      license: cached.license,
    };
    cachedArt += 1;
  }

  for (const pkg of result.scenery.packages) {
    pkg.thumbnailUrl = pkg.thumbnail ? encodeImagePath(pkg.thumbnail) : null;
  }

  result.stats.artFromCache = cachedArt;
  return result;
}

/** Fly's answers for the library as it stands. The route data loads on first use. */
function flyDesk() {
  desk ||= new FlyDesk(loadRoutes());
  desk.open(lastScan);
  return desk;
}

function findAircraft(id) {
  if (!lastScan) return null;
  return lastScan.aircraft.find((aircraft) => aircraft.id === id) || null;
}

let identifying = false;

/**
 * Look up stock aircraft the catalog does not know, after a scan and out of
 * its way. If any are named, the window is told to scan again, which is then
 * instant for them because the answers are on disk. Never runs with photos
 * off: that setting means no network at all.
 */
async function identifyUnknown(slugs, engineTitles) {
  if (identifying || (!slugs.length && !engineTitles.length) || settings.get('artSource') === 'off') return;
  identifying = true;
  try {
    const named = slugs.length ? await identifySlugs(slugs, { cacheFile: identifyCacheFile(), budgetMs: 120000 }) : new Map();
    // Only stock aircraft whose engine is still unknown are asked about, so
    // anything that comes back is new.
    const engines = engineTitles.length ? await enginesFor(engineTitles, { cacheFile: enginesCacheFile() }) : new Map();
    const improved = named.size + engines.size;
    if (improved && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('scan:improved', improved);
  } catch {
    // Naming is a nicety; the scan already stands without it.
  } finally {
    identifying = false;
  }
}

const identifyCacheFile = () => path.join(app.getPath('userData'), 'identified-aircraft.json');
const enginesCacheFile = () => path.join(app.getPath('userData'), 'stock-engines.json');
const correctionsFile = () => path.join(app.getPath('userData'), 'aircraft-corrections.json');
const controlsFile = () => path.join(app.getPath('userData'), 'aircraft-controls.json');

async function runScan() {
  const result = await scanAll({
    searched: await readIdentified(identifyCacheFile()),
    corrected: await readCorrections(correctionsFile()),
    controlChoices: await readControlChoices(controlsFile()),
    stockEngines: await readEngines(enginesCacheFile()),
    extraRoots: settings.get('extraRoots'),
    onProgress: (progress) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('scan:progress', progress);
    },
  });
  lastScan = await decorateScan(result);
  identifyUnknown(
    result.diagnostics.unknownStockAircraft,
    // Asked once each: a miss is remembered, so this list costs nothing later.
    [...new Set(result.aircraft.filter((a) => a.sealed && a.engineSource !== 'search' && (a.wiki || a.name)).map((a) => a.wiki || a.name))],
  );
  return lastScan;
}

const mica = supportsMica(process.platform, require('node:os').release());

/** Windows draws Mica and the caption buttons, so it has to know the app's theme. */
function applyWindowTheme() {
  const theme = settings.get('theme');
  nativeTheme.themeSource = ['light', 'system'].includes(theme) ? theme : 'dark';
  refreshOverlay();
}

function refreshOverlay() {
  if (process.platform !== 'win32' || !mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setTitleBarOverlay(overlayFor(nativeTheme.shouldUseDarkColors, mica));
}

function accentColor() {
  try {
    return systemPreferences.getAccentColor();
  } catch {
    return null; // the page keeps its own blue
  }
}

function registerIpc() {
  ipcMain.handle('window:look', () => ({ mica, accent: accentColor() }));
  ipcMain.handle('settings:get', () => settings.data);

  ipcMain.handle('settings:set', async (_event, patch) => {
    await settings.set(patch || {});
    if (patch && 'theme' in patch) applyWindowTheme();
    return settings.data;
  });

  ipcMain.handle('scan:run', async () => runScan());

  ipcMain.handle('art:get', async (_event, aircraftId, options = {}) => {
    const aircraft = findAircraft(aircraftId);
    if (!aircraft) return null;

    if (!options.force) {
      const cached = await artCache.lookupCached(aircraftId);
      if (cached) return { url: encodeImagePath(cached.file), origin: cached.origin, ...cached, file: undefined };
    }

    if (settings.get('artSource') === 'off') return null;
    artCache.setSource(settings.get('artSource'));
    const fetched = await artCache.fetchFor(aircraft, { force: Boolean(options.force) });
    if (!fetched) return null;

    // Keep the scan copy in step so the grid repaints from the new artwork.
    aircraft.art = {
      url: encodeImagePath(fetched.file),
      origin: fetched.origin,
      pageTitle: fetched.pageTitle,
      pageUrl: fetched.pageUrl,
      description: fetched.description,
    };
    return { ...aircraft.art, ...fetched, url: aircraft.art.url, file: undefined };
  });

  ipcMain.handle('art:setOverride', async (_event, aircraftId) => {
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose a thumbnail image',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }],
    });
    if (picked.canceled || !picked.filePaths.length) return null;

    const file = await artCache.setOverride(aircraftId, picked.filePaths[0]);
    return { url: encodeImagePath(file), origin: 'override' };
  });

  // Lets the user drop in any picture they like — an official screenshot, one
  // of their own, anything — without the app itself redistributing artwork.
  ipcMain.handle('art:pasteOverride', async (_event, aircraftId) => {
    const image = clipboard.readImage();
    if (image.isEmpty()) return null;

    const file = await artCache.setOverrideFromBuffer(aircraftId, image.toPNG(), '.png');
    const aircraft = findAircraft(aircraftId);
    if (aircraft) aircraft.art = { url: encodeImagePath(file), origin: 'override' };
    return { url: encodeImagePath(file), origin: 'override' };
  });

  ipcMain.handle('art:clearOverride', async (_event, aircraftId) => artCache.clearOverride(aircraftId));

  // Stock aircraft names, set by hand. The search goes online, so it follows
  // the same rule as photos: off means no network at all.
  ipcMain.handle('names:search', async (_event, query) => {
    if (settings.get('artSource') === 'off') return { offline: true, results: [] };
    try {
      return { results: await searchAircraft(query) };
    } catch {
      return { failed: true, results: [] };
    }
  });

  /**
   * `choice` is `{ wikidata }` for a search result, `{ name, manufacturer,
   * category }` for a name typed in, or null to drop the correction.
   */
  ipcMain.handle('names:correct', async (_event, aircraftId, choice) => {
    const aircraft = findAircraft(aircraftId);
    // Only stock aircraft: an add-on's name is read from its own files.
    if (!aircraft || !aircraft.sealed || !aircraft.stockSlug) return { ok: false };
    let entry = null;
    if (choice && choice.wikidata) {
      if (settings.get('artSource') === 'off') return { ok: false, offline: true };
      try {
        entry = await entryForItem(choice.wikidata);
      } catch {
        return { ok: false, failed: true };
      }
      if (!entry) return { ok: false };
    } else if (choice) {
      entry = choice;
    }
    const saved = await saveCorrection(correctionsFile(), aircraft.stockSlug, entry);
    if (choice && !saved) return { ok: false };
    // A photo found under the old name is likely of the wrong aircraft.
    await artCache.forget(aircraftId);
    return { ok: true };
  });

  // Yoke or stick, set by hand. Null goes back to the app's own answer.
  ipcMain.handle('controls:set', async (_event, aircraftId, kind) => {
    const aircraft = findAircraft(aircraftId);
    if (!aircraft || !aircraft.controlKey) return { ok: false };
    await saveControlChoice(controlsFile(), aircraft.controlKey, kind);
    return { ok: true };
  });

  ipcMain.handle('art:sources', () => ({
    sources: listSources(),
    current: settings.get('artSource') || DEFAULT_SOURCE,
  }));

  ipcMain.handle('art:cacheInfo', async () => artCache.size());

  ipcMain.handle('art:clearCache', async () => {
    await artCache.clear();
    return true;
  });

  ipcMain.handle('fly:airports', () => flyDesk().airports());
  ipcMain.handle('fly:routes', (_event, ident) => flyDesk().routes(String(ident)));
  ipcMain.handle('fly:routed', (_event, packageId) => flyDesk().routed(packageId));

  // "Off" means no network at all, so only tiles already saved are given then.
  ipcMain.handle('terrain:tile', (_event, z, x, y) => terrain.get(z, x, y, { online: settings.get('artSource') !== 'off' }));
  ipcMain.handle('terrain:cacheInfo', () => terrain.size());
  ipcMain.handle('terrain:clearCache', () => terrain.clear());

  ipcMain.handle('shell:openPath', async (_event, target) => {
    if (!target) return false;
    // Only ever open something we saw during a scan.
    if (!isAllowedImagePath(target)) return false;
    const error = await shell.openPath(target);
    return !error;
  });

  ipcMain.handle('shell:openExternal', async (_event, url) => {
    if (!/^https:\/\//i.test(url || '')) return false;
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle('roots:add', async () => {
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Select your Community folder, or the folder that contains it',
      properties: ['openDirectory'],
    });
    if (picked.canceled || !picked.filePaths.length) return { added: false, reason: 'cancelled' };

    // Accept the Community folder itself as well as its parent.
    const root = resolvePackagesRoot(picked.filePaths[0]);
    if (!root) return { added: false, reason: 'not-a-packages-root', dir: picked.filePaths[0] };

    const extraRoots = [...new Set([...settings.get('extraRoots'), root])];
    await settings.set({ extraRoots });
    allowRoot(root);
    return { added: true, dir: root, extraRoots };
  });

  /** Where an install is looked for, so the app can say so when it finds none. */
  ipcMain.handle('roots:candidates', () => candidateLocations());

  // What would be scanned, without scanning it: the welcome screen names the
  // installs it found before the user commits to anything.
  ipcMain.handle('installs:list', async () =>
    (await listInstalls(settings.get('extraRoots'))).map((install) => ({
      sim: install.sim,
      store: install.store,
      packagesRoot: install.packagesRoot,
    })),
  );

  ipcMain.handle('roots:remove', async (_event, dir) => {
    const extraRoots = settings.get('extraRoots').filter((root) => root !== dir);
    await settings.set({ extraRoots });
    return extraRoots;
  });
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 600,
    // Mica shows through a clear background. Without it, the theme's ground,
    // so a resize never flashes another colour.
    ...(mica
      ? { backgroundMaterial: 'mica', backgroundColor: '#00000000' }
      : { backgroundColor: nativeTheme.shouldUseDarkColors ? '#202020' : '#f3f3f3' }),
    titleBarStyle: 'hidden',
    titleBarOverlay: overlayFor(nativeTheme.shouldUseDarkColors, mica),
    show: false,
    title: 'MSFS Quick Viewer',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  // Nothing in this app should open a second window or navigate away.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  // Built from ui/ by Vite (`npm run build:ui`); see vite.config.mjs.
  await mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

app.whenReady().then(async () => {
  // No menu bar at all. `autoHideMenuBar` only hid Electron's stock
  // File / Edit / View / Window menu, and pressing Alt brought it back: a
  // developer menu (reload, dev tools, zoom) this app has no use for.
  // Text editing shortcuts in the search box are handled by Chromium itself
  // on Windows, so nothing a user relies on lived in that menu.
  Menu.setApplicationMenu(null);

  const userData = app.getPath('userData');
  await fsp.mkdir(userData, { recursive: true });

  settings = new JsonStore(path.join(userData, 'settings.json'), DEFAULT_SETTINGS);
  settings.load();

  // Older builds stored a boolean; carry that choice over.
  if (settings.get('artSource') === undefined || typeof settings.get('onlineArt') === 'boolean') {
    const legacy = settings.get('onlineArt');
    await settings.set({ artSource: legacy === false ? 'off' : settings.get('artSource') || DEFAULT_SOURCE });
  }

  artCache = new ArtCache(userData, settings.get('artSource'));
  await artCache.init();
  allowRoot(artCache.dir);

  terrain = new TerrainCache(path.join(userData, 'terrain'));
  terrain.prune().catch((err) => console.error('terrain not pruned:', err.message));
  allowRoot(artCache.overridesDir);
  for (const root of settings.get('extraRoots')) allowRoot(root);

  registerImageProtocol();
  registerIpc();
  applyWindowTheme();
  nativeTheme.on('updated', refreshOverlay);
  systemPreferences.on('accent-color-changed', (_event, accent) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('window:accent', accent);
  });
  await createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
