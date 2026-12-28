'use strict';

// Developer check of Fly against the real library: from an airport, narrowed
// by type, aircraft and airline, onward, and back.
//   npx electron scripts/fly-checks.js
//
// Runs on a copy of the profile (see profile.js).

const path = require('node:path');

const { app, BrowserWindow } = require('electron');

const { useProfileCopy } = require('./profile');
const { libraryReady } = require('./ready');

// Another window in front must not slow this one down.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

app.setName('MSFS Quick Viewer');
useProfileCopy(app, { welcomed: true, lastSection: 'aircraft' });
require(path.join(__dirname, '..', 'src', 'main', 'main.js'));

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const problems = [];
const check = (ok, label, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? `: ${detail}` : ''}`);
  if (!ok) problems.push(label);
};

app.whenReady().then(async () => {
  await wait(800);
  const win = BrowserWindow.getAllWindows()[0];
  const run = (code) => win.webContents.executeJavaScript(code);
  const key = async (keyCode) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode });
    await wait(350);
  };
  const search = async (text) => {
    await run(`(() => {
      const input = document.getElementById('search');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(text)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await wait(500);
  };
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 3) errors.push(message);
  });
  await libraryReady(win);
  win.focus();

  // ---- Fly: from an airport, narrowed by aircraft and airline, and back.
  const until = async (code, tries = 40) => {
    for (let i = 0; i < tries; i += 1) {
      const got = await run(code);
      if (got) return got;
      await wait(250);
    }
    return null;
  };
  const rows = () => run("document.querySelectorAll('#route-list li').length");
  const heading = () => run("document.querySelector('.fly-side h2').textContent");
  const optionsOf = async (id) => {
    await run(`document.getElementById('${id}').click(); true`);
    await wait(400);
    return run("[...document.querySelectorAll('[data-slot=select-content][data-open] [role=option]')].map((node) => node.textContent.trim())");
  };
  const take = async (index) => {
    await run(`document.querySelectorAll('[data-slot=select-content][data-open] [role=option]')[${index}].click(); true`);
    await wait(400);
  };
  await run("document.getElementById('nav-fly').click(); true");
  const mine = await until("document.querySelectorAll('#fly-airports li').length");
  if (!mine) console.log('SKIP fly: no airport here has airline routes');
  else {
    check(Boolean(await until("document.querySelectorAll('#route-map .map-marker').length")), 'Fly starts with your airports on the map', `${mine} airports`);
    // The one with the most routes gives every filter something to do.
    const busiest = await run(`(async () => {
      const counts = await Promise.all((await api.flyAirports()).map(async ({ ident }) => [ident, (await api.flyRoutes(ident)).routes.length]));
      return counts.sort((a, b) => b[1] - a[1])[0];
    })()`);
    await run(`document.querySelector('#fly-airports [data-ident="${busiest[0]}"]').click(); true`);
    await until("document.querySelectorAll('#route-list li').length");
    const total = await rows();
    check(total === busiest[1], 'an airport lists every route from it', `${busiest[0]}, ${total}`);
    check((await run("document.querySelectorAll('#route-map .map-marker.end').length")) > 0 && (await run("Boolean(document.getElementById('routes-sure'))")), 'and draws them');

    const kinds = await optionsOf('fly-kind');
    check(kinds[0] === 'All types' && kinds.length > 2, 'types can be chosen', kinds.join(', '));
    await take(1);
    const byKind = await rows();
    check(byKind > 0 && byKind < total, 'a type narrows the routes', `${byKind}`);
    await optionsOf('fly-family');
    await take(1);
    const byFamily = await rows();
    check(byFamily > 0 && byFamily <= byKind, 'an aircraft narrows them more', `${byFamily}`);
    const airlines = await optionsOf('fly-airline');
    await take(1);
    const byAirline = await rows();
    check(byAirline > 0 && byAirline <= byFamily, 'and an airline on top of that', `${airlines[1]}, ${byAirline}`);

    const chosen = await run("document.querySelector('#fly-family [data-slot=select-value]').textContent");
    await run("document.querySelector('#route-list .route-row').click(); true");
    const detail = await until("document.querySelector('#route-detail .route-legs') && document.querySelector('#route-detail .route-legs').textContent");
    check(Boolean(detail) && detail.includes(airlines[1]) && detail.includes(chosen.trim()), 'a destination says who flies there and with what', detail);
    await key('Escape');
    check((await rows()) === byAirline, 'Back returns to the list, still narrowed');
    await search('zzzz no such place');
    await wait(500);
    check(await run("Boolean(document.getElementById('fly-empty'))"), 'a search with no answer says so');
    await run("document.querySelector('#fly-empty button').click(); true");
    await wait(500);
    check((await rows()) === total, 'and offers every route again');
    await run("document.getElementById('fly-owned').click(); true");
    await wait(300);
    const owned = await rows();
    check(owned < total && (await run("[...document.querySelectorAll('#route-list .route-row')].every((row) => row.classList.contains('owned'))")), 'only airports I have', `${owned}`);
    await run("document.getElementById('fly-owned').click(); true");

    await wait(300);
    await run("document.querySelector('#route-list .route-row').click(); true");
    await until("document.getElementById('routes-onward')");
    const next = (await heading()).split(' to ')[1];
    await run("document.getElementById('routes-onward').click(); true");
    check(Boolean(await until(`(document.querySelector('.fly-side-head p').textContent || '').startsWith('${next}')`)), 'a route can be followed onward', next);
    await key('Escape');
    check(Boolean(await until(`(document.querySelector('.fly-side-head p').textContent || '').startsWith('${busiest[0]}')`)), 'and back');

    // From a scenery page.
    await run("document.getElementById('nav-scenery').click(); true");
    await wait(400);
    await run("[...document.querySelectorAll('#scenery-view button')].find((node) => node.textContent.trim() === 'Photos').click(); true");
    await wait(500);
    const opened = await run(`(async () => {
      const counts = new Map();
      for (const { packageId } of await api.flyAirports()) if (packageId) counts.set(packageId, (counts.get(packageId) || 0) + 1);
      const card = [...document.querySelectorAll('.content .card')].find((node) => counts.get(node.dataset.id) === 1);
      if (card) card.click();
      return Boolean(card);
    })()`);
    if (!opened) console.log('SKIP scenery page routes: no package here has just one airport with routes');
    else {
      const label = await until("document.getElementById('show-routes') && document.getElementById('show-routes').textContent");
      await run("document.getElementById('show-routes').click(); true");
      check(Boolean(label) && Boolean(await until("document.querySelectorAll('#route-list li').length")), "a scenery page opens its airport's routes", label);
    }
  }

  check(errors.length === 0, 'no renderer errors', errors.slice(0, 3).join(' | '));

  console.log(problems.length ? `FLY CHECKS FAILED (${problems.length})` : 'FLY CHECKS OK');
  app.exit(problems.length ? 1 : 0);
}).catch((err) => {
  // Without this a throw above leaves the window open and the run hanging.
  console.error('FLY CHECKS FAILED:', err.message);
  app.exit(1);
});
