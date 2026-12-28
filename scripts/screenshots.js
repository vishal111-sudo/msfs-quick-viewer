'use strict';

// Regenerates the README screenshots in docs/ from the real app.
//
//   npm run build:ui && npx electron scripts/screenshots.js
//
// Runs on a copy of the real profile (so the grid has real artwork) past the
// welcome screen, waits for the startup toast to clear, and captures the
// library in both themes and one aircraft's page. Every capture goes through the same redaction as the other
// dev scripts, so no real drive letter or Windows username can reach the repo.

const path = require('node:path');
const fs = require('node:fs');

const { app, BrowserWindow } = require('electron');

const { useProfileCopy } = require('./profile');
const { redactForScreenshot } = require('./redact');

app.setName('MSFS Quick Viewer');
useProfileCopy(app, { welcomed: true, lastFilters: {}, lastSection: 'aircraft', lastSceneryFilters: {}, lastSceneryView: 'map', mapTerrain: false, theme: 'dark', cardSize: 'medium' });

require(path.join(__dirname, '..', 'src', 'main', 'main.js'));

const DOCS = path.join(__dirname, '..', 'docs');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app
  .whenReady()
  .then(async () => {
    let win = null;
    while (!win) {
      await sleep(50);
      win = BrowserWindow.getAllWindows()[0];
    }
    win.setSize(1440, 900);
    const js = (code) => win.webContents.executeJavaScript(code);

    for (let i = 0; i < 150; i += 1) {
      if (await js(`!document.getElementById('splash') && document.querySelectorAll('.card').length > 0`).catch(() => false)) break;
      await sleep(200);
    }
    // Mica is drawn by Windows, not the page, so a capture needs a solid ground.
    await js(`document.documentElement.dataset.mica = 'off'; true`);
    // Let the first screenful of artwork land and the startup toast clear.
    await sleep(6000);

    const capture = async (name) => {
      await redactForScreenshot(win);
      fs.writeFileSync(path.join(DOCS, name), (await win.webContents.capturePage()).toPNG());
      console.log('wrote docs/' + name);
    };

    await capture('screenshot-library.png');

    await js(`(document.querySelector('.card[data-family="Boeing 737"]') || document.querySelector('.card')).click(); true`);
    await sleep(2500);
    await capture('screenshot-aircraft.png');
    await js(`document.querySelector('.page-back').click(); true`);

    await js(`document.getElementById('nav-scenery').click(); true`);
    await sleep(2000);
    // North America, where the lakes and state lines are.
    await js(`(() => {
      const map = document.getElementById('scenery-map');
      const { left, top, width, height } = map.getBoundingClientRect();
      for (let i = 0; i < 6; i += 1) {
        map.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: left + width * 0.2, clientY: top + height * 0.52, bubbles: true, cancelable: true }));
      }
    })()`);
    await sleep(800);
    await capture('screenshot-map.png');
    await js(`document.getElementById('toggle-terrain').click(); true`);
    await sleep(5000);
    await capture('screenshot-terrain.png');
    await js(`document.getElementById('toggle-terrain').click(); true`);

    // Fly: a busy airport, then one aircraft from it.
    await js(`document.getElementById('nav-fly').click(); true`);
    await sleep(1500);
    await js(`(document.querySelector('#fly-airports [data-ident="KDEN"]') || document.querySelector('#fly-airports button')).click(); true`);
    await sleep(2000);
    await capture('screenshot-fly.png');
    await js(`document.getElementById('fly-family').click(); true`);
    await sleep(600);
    await js(`[...document.querySelectorAll('[data-slot=select-content][data-open] [role=option]')].find((node) => node.textContent.trim() === 'Boeing 787').click(); true`);
    await sleep(800);
    await js(`document.querySelector('#route-list button').click(); true`);
    await sleep(1200);
    await capture('screenshot-flight.png');
    await js(`document.getElementById('nav-aircraft').click(); true`);

    await js(`document.documentElement.dataset.theme = 'light'; true`);
    await sleep(800);
    await capture('screenshot-light.png');

    app.exit(0);
  })
  .catch((err) => {
    console.error('SCREENSHOTS FAILED:', err);
    app.exit(1);
  });
