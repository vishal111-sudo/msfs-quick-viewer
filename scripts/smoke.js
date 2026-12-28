'use strict';

// Developer smoke test: boots the real app, waits for the first scan to
// finish, reports any renderer console errors, and writes a screenshot.
//   npx electron scripts/smoke.js [outputPng]

const path = require('node:path');
const fsp = require('node:fs/promises');

const { app, BrowserWindow } = require('electron');

const { useProfileCopy } = require('./profile');
const { libraryReady } = require('./ready');
const { redactForScreenshot } = require('./redact');

// Mica is drawn by Windows, not the page, so a capture would show nothing
// behind it. This gives the page its solid ground instead.
const SOLID = "document.documentElement.dataset.mica = 'off'; true";

// Wait for a paint, but not forever: Chromium pauses requestAnimationFrame for
// a window behind others, and an unbounded wait here hung whole runs.
const NEXT_PAINT = `Promise.race([
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  new Promise((resolve) => setTimeout(resolve, 500)),
])`;

const OUT = process.argv[2] || path.join(__dirname, '..', 'smoke.png');
const problems = [];

// Launched as `electron scripts/smoke.js`, Electron names the app "Electron"
// and picks a different userData folder than the packaged app. Pin the name so
// the smoke run exercises the same settings and art cache as the real thing.
app.setName('MSFS Quick Viewer');

// ...but on a copy: the run clicks through the welcome screen, and must not
// do that to the real profile. See profile.js.
useProfileCopy(app);

require(path.join(__dirname, '..', 'src', 'main', 'main.js'));

app.whenReady().then(async () => {
  // Give main.js a tick to create its window.
  await new Promise((resolve) => setTimeout(resolve, 800));
  const win = BrowserWindow.getAllWindows()[0];
  if (!win) {
    console.error('SMOKE: no window created');
    app.exit(1);
    return;
  }

  win.webContents.on('console-message', (_event, level, message, line, source) => {
    const tag = ['verbose', 'info', 'warning', 'error'][level] || level;
    console.log(`  [renderer:${tag}] ${message}${source ? ` (${source}:${line})` : ''}`);
    if (level >= 2) problems.push(message);
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    problems.push(`renderer gone: ${details.reason}`);
  });

  // An async handler that throws produces an unhandled rejection, which never
  // reaches console-message — so surface those explicitly.
  await win.webContents.executeJavaScript(`
    window.__rejections = [];
    addEventListener('unhandledrejection', (event) => {
      window.__rejections.push(String((event.reason && event.reason.stack) || event.reason));
    });
    addEventListener('error', (event) => {
      window.__rejections.push('error: ' + String(event.message));
    });
    true
  `);

  if (!(await libraryReady(win))) problems.push('the library did not load');
  const summary = await win.webContents
    .executeJavaScript(
      `(() => ({
         count: document.getElementById('result-count').textContent,
         cards: document.querySelectorAll('.card').length,
         withImg: document.querySelectorAll('.card img').length,
         shelves: document.querySelectorAll('.shelf').length,
         firstCards: [...document.querySelectorAll('.card-title')].slice(0, 6).map(n => n.textContent),
      }))()`,
    )
    .catch((err) => ({ error: err.message }));

  console.log('SMOKE summary:', JSON.stringify(summary, null, 2));

  // Let the lazy artwork requests for the first screenful land.
  await win.webContents.executeJavaScript(SOLID);
  await new Promise((resolve) => setTimeout(resolve, 8000));
  const redacted = await redactForScreenshot(win);
  console.log('SMOKE redacted', redacted.length, 'text nodes:', JSON.stringify(redacted));
  const shot = await win.webContents.capturePage();
  await fsp.writeFile(OUT, shot.toPNG());
  console.log('SMOKE screenshot:', OUT);

  // The background photo sweep should be reporting real progress by now.
  const progress = await win.webContents.executeJavaScript(`(() => {
    // Present only while a sweep is running.
    const box = document.getElementById('art-progress');
    return {
      visible: Boolean(box),
      text: box ? document.getElementById('art-progress-text').textContent : null,
      percent: box ? document.getElementById('art-progress-bar').value : null,
    };
  })()`);
  console.log('SMOKE art progress:', JSON.stringify(progress));

  // Open the family with the most versions, so the screenshot exercises the
  // versions row and the livery row too.
  const opened = await win.webContents.executeJavaScript(`(() => {
    const cards = [...document.querySelectorAll('.card')];
    const versions = (card) => parseInt((card.querySelector('.card-badge') || {}).textContent, 10) || 1;
    const target = cards.reduce((best, card) => (versions(card) > versions(best) ? card : best), cards[0]);
    if (!target) return null;
    target.scrollIntoView();
    target.click();
    return target.querySelector('.card-title').textContent + ' (' + versions(target) + ' versions)';
  })()`);
  // capturePage can hand back the previous composited frame, so wait for the
  // page to be painted rather than merely present in the DOM.
  await win.webContents.executeJavaScript(NEXT_PAINT);
  await new Promise((resolve) => setTimeout(resolve, 2000));
  await redactForScreenshot(win);
  const detailShot = await win.webContents.capturePage();
  const detailOut = OUT.replace(/.png$/, '-detail.png');
  await fsp.writeFile(detailOut, detailShot.toPNG());
  const pageOpen = await win.webContents.executeJavaScript("!!document.getElementById('detail')");
  console.log('SMOKE aircraft page:', opened, '| open:', pageOpen, '->', detailOut);
  if (!pageOpen) problems.push('aircraft page did not open');

  // Escape goes back to the library.
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  await new Promise((resolve) => setTimeout(resolve, 900));
  const detailClosed = await win.webContents.executeJavaScript("!document.getElementById('detail')");
  if (!detailClosed) problems.push('aircraft page did not close');

  // Ctrl+K: the jump menu lists every aircraft and finds one by typing.
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'K', modifiers: ['control'] });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'K', modifiers: ['control'] });
  await new Promise((resolve) => setTimeout(resolve, 700));
  const jump = await win.webContents.executeJavaScript(`(() => {
    const menu = document.getElementById('command-menu');
    return { open: Boolean(menu), items: menu ? menu.querySelectorAll('[cmdk-item]').length : 0 };
  })()`);
  console.log('SMOKE jump menu:', JSON.stringify(jump));
  if (!jump.open || jump.items < 5) problems.push('jump menu did not open');
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  await new Promise((resolve) => setTimeout(resolve, 500));

  // Settings asks main for the photo sources, so prove it actually renders.
  await win.webContents.executeJavaScript("document.getElementById('open-settings').click(); true");
  await new Promise((resolve) => setTimeout(resolve, 1500));
  // The theme select lists its options only while open.
  await win.webContents.executeJavaScript("document.getElementById('setting-theme').click(); true");
  await new Promise((resolve) => setTimeout(resolve, 500));
  const settingsState = await win.webContents.executeJavaScript(`(() => {
    const page = document.getElementById('settings');
    return {
      open: Boolean(page),
      sources: [...document.querySelectorAll('[data-slot="select-item"]')].map((o) => o.textContent.trim()),
      chosen: page ? page.querySelector('#setting-theme').textContent.trim() : null,
      sections: page ? page.querySelectorAll('.section').length : 0,
    };
  })()`);
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  await new Promise((resolve) => setTimeout(resolve, 400));
  console.log('SMOKE settings:', JSON.stringify(settingsState));
  if (!settingsState.open || settingsState.sources.length < 3) problems.push('settings page incomplete');

  await redactForScreenshot(win);
  const settingsShot = await win.webContents.capturePage();
  await fsp.writeFile(OUT.replace(/.png$/, '-settings.png'), settingsShot.toPNG());

  const after = await win.webContents
    .executeJavaScript(`document.querySelectorAll('.card img').length`)
    .catch(() => -1);
  console.log('SMOKE cards with artwork after wait:', after);

  // Light theme gets its own capture: a dark-only palette hides plenty.
  await win.webContents.executeJavaScript(
    "document.getElementById('nav-aircraft').click(); document.documentElement.dataset.theme = 'light'; true",
  );
  await win.webContents.executeJavaScript(NEXT_PAINT);
  await new Promise((resolve) => setTimeout(resolve, 1200));
  await redactForScreenshot(win);
  const lightShot = await win.webContents.capturePage();
  await fsp.writeFile(OUT.replace(/.png$/, '-light.png'), lightShot.toPNG());
  console.log('SMOKE light theme:', OUT.replace(/.png$/, '-light.png'));
  await win.webContents.executeJavaScript("document.documentElement.dataset.theme = 'dark'; true");

  const rejections = await win.webContents.executeJavaScript('window.__rejections').catch(() => []);
  for (const rejection of rejections || []) {
    console.log('  [unhandled]', rejection);
    problems.push(rejection);
  }

  console.log(problems.length ? `SMOKE PROBLEMS (${problems.length})` : 'SMOKE OK: no renderer errors');
  app.exit(problems.length ? 1 : 0);
}).catch((err) => {
  // Without this the run hangs: a rejection here is unhandled, Electron keeps
  // the window open, and the script neither writes a screenshot nor exits.
  console.error('SMOKE FAILED:', err && err.stack ? err.stack : err);
  app.exit(1);
});
