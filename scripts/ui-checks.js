'use strict';

// Developer check of the scenery and naming UI against the real library:
// scenery tiers in the detail panel, the stock airport layer on the map, and
// naming a stock aircraft by hand then undoing it. Prints counts and
// pass/fail only, never library content.
//   npx electron scripts/ui-checks.js
//
// Runs on a copy of the profile (see profile.js), so the name it saves and
// undoes never touches the real one.

const path = require('node:path');

const { app, BrowserWindow } = require('electron');

const { useProfileCopy } = require('./profile');

app.setName('MSFS Quick Viewer');
useProfileCopy(app);
require(path.join(__dirname, '..', 'src', 'main', 'main.js'));

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const problems = [];
const check = (ok, label, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? `: ${detail}` : ''}`);
  if (!ok) problems.push(label);
};

// In-page helpers, defined once.
const HELPERS = `
  window.__qv = {
    press(group, label) {
      const button = [...document.querySelectorAll('#' + group + ' button')].find((node) => node.textContent.trim() === label);
      if (button) button.click();
      return Boolean(button);
    },
    type(id, value) {
      const input = document.getElementById(id);
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    },
    close(id) {
      const panel = document.getElementById(id);
      const button = panel && panel.querySelector('.side-close');
      if (button) button.click();
      return Boolean(button);
    },
  };
  true
`;

app.whenReady().then(async () => {
  await wait(800);
  const win = BrowserWindow.getAllWindows()[0];
  const run = (code) => win.webContents.executeJavaScript(code);
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 3) errors.push(message);
  });

  // Past the welcome screen, then wait for the scan.
  for (let i = 0; i < 40; i += 1) {
    const state = await run(`(() => {
      const button = document.querySelector('#welcome .welcome-start');
      if (!button) {
        // Before the page has mounted neither screen exists; that is not "past it".
        const mounted = document.getElementById('splash') || document.querySelector('.card');
        return mounted && !document.getElementById('welcome') ? 'none' : 'loading';
      }
      if (button.disabled) return 'loading';
      button.click();
      return 'clicked';
    })()`).catch(() => 'loading');
    if (state !== 'loading') break;
    await wait(100);
  }
  for (let i = 0; i < 90; i += 1) {
    await wait(700);
    const ready = await run("!document.getElementById('splash') && !document.getElementById('welcome') && document.querySelectorAll('.card').length > 0").catch(() => false);
    if (ready) break;
  }
  await run(HELPERS);

  // ---- Scenery: the stock airport under each add-on airport.
  await run("__qv.press('section', 'Scenery')");
  await wait(1200);
  const tiers = await run(`(() => {
    const facet = [...document.querySelectorAll('.facet')].find((node) => /Stock airport/.test(node.textContent));
    return facet ? facet.textContent : null;
  })()`);
  check(Boolean(tiers) && /Handcrafted/.test(tiers) && /Generated/.test(tiers), 'scenery has a Stock airport filter with both tiers');

  const drawer = await run(`(async () => {
    const cards = [...document.querySelectorAll('.card')];
    for (const card of cards.slice(0, 60)) {
      card.click();
      await new Promise((resolve) => setTimeout(resolve, 500));
      const panel = document.getElementById('scenery-detail');
      const tier = panel && panel.querySelector('[data-tier]');
      if (tier) {
        const text = tier.textContent;
        __qv.close('scenery-detail');
        await new Promise((resolve) => setTimeout(resolve, 500));
        return text;
      }
      __qv.close('scenery-detail');
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    return null;
  })()`);
  check(Boolean(drawer) && /^Without it: (handcrafted|generated) stock airport$/.test(drawer), 'scenery panel says what the sim shows without the add-on', drawer || 'none found');

  // ---- Map: the stock airport layer is off until asked for.
  await run("__qv.press('scenery-view', 'Map')");
  await wait(1500);
  const before = await run("document.querySelectorAll('.map-stock').length");
  const toggled = await run("(() => { const b = document.getElementById('toggle-stock-airports'); if (b) b.click(); return Boolean(b); })()");
  await wait(800);
  const after = await run(`({
    shown: document.querySelectorAll('.map-stock').length,
    pressed: document.getElementById('toggle-stock-airports').getAttribute('aria-pressed'),
    addons: document.querySelectorAll('.map-marker').length,
  })`);
  check(toggled && before === 0 && after.shown > 0 && after.pressed === 'true', 'stock airport layer toggles on', `${before} -> ${after.shown}, add-on markers ${after.addons}`);
  await run("document.getElementById('toggle-stock-airports').click(); true");
  await wait(500);
  check((await run("document.querySelectorAll('.map-stock').length")) === 0, 'stock airport layer toggles off');
  await run("__qv.press('scenery-view', 'Grid')");
  await run("__qv.press('section', 'Aircraft')");
  await wait(1500);

  // ---- Naming a stock aircraft by hand, then undoing it.
  const target = await run(`(async () => {
    for (const card of [...document.querySelectorAll('.card')].slice(0, 300)) {
      card.click();
      await new Promise((resolve) => setTimeout(resolve, 350));
      const note = document.querySelector('#detail #identified-note');
      if (note && note.dataset.source && note.dataset.source !== 'hand') {
        return { id: card.dataset.id, source: note.dataset.source, name: document.querySelector('#detail .side-title').textContent };
      }
      __qv.close('detail');
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    return null;
  })()`);
  check(Boolean(target), 'a stock aircraft offers a name correction', target ? `source ${target.source}` : 'none found');

  if (target) {
    await run("document.getElementById('name-fix-open').click(); true");
    await wait(500);
    const panel = await run("Boolean(document.getElementById('name-fix-name'))");
    check(panel, 'the correction editor opens');
    await run("__qv.type('name-fix-name', 'Test Name By Hand'); __qv.type('name-fix-maker', 'Testmaker'); true");
    await wait(200);
    await run("document.querySelector('.name-fix-typed button[type=submit]').click(); true");
    // Saving rescans quietly; the panel stays on the same aircraft.
    let renamed = null;
    for (let i = 0; i < 40 && !renamed; i += 1) {
      await wait(500);
      renamed = await run(`(() => {
        const title = document.querySelector('#detail .side-title');
        const note = document.querySelector('#detail #identified-note');
        return title && note && note.dataset.source === 'hand' ? title.textContent : null;
      })()`);
    }
    check(renamed === 'Testmaker Test Name By Hand', 'a typed name replaces the old one', String(renamed));

    await run("document.getElementById('name-fix-undo').click(); true");
    let restored = null;
    for (let i = 0; i < 40 && !restored; i += 1) {
      await wait(500);
      restored = await run(`(() => {
        const title = document.querySelector('#detail .side-title');
        const note = document.querySelector('#detail #identified-note');
        return title && note && note.dataset.source !== 'hand' ? title.textContent : null;
      })()`);
    }
    check(restored === target.name, 'undo puts the old name back', restored === target.name ? '' : 'name differs');

    // The search goes online, so it only counts when photos are not Off.
    await run("document.getElementById('name-fix-open').click(); true");
    await wait(400);
    await run("__qv.type('name-fix-query', 'Cessna 208 Caravan'); document.querySelector('#name-fix form button[type=submit]').click(); true");
    let found = null;
    for (let i = 0; i < 30 && found === null; i += 1) {
      await wait(500);
      found = await run("(() => { const list = document.querySelector('.name-fix-results'); return list ? list.querySelectorAll('button').length : null; })()");
    }
    if (found === null) console.log('SKIP search: no answer (offline, or photos are Off)');
    else check(found > 0, 'a typed search lists aircraft to choose from', `${found} results`);

    if (found > 0) {
      const picked = await run("(() => { const b = document.querySelector('.name-fix-results button'); const label = b.querySelector('.name-fix-label').textContent; b.click(); return label; })()");
      let named = null;
      for (let i = 0; i < 40 && !named; i += 1) {
        await wait(500);
        named = await run(`(() => {
          const note = document.querySelector('#detail #identified-note');
          return note && note.dataset.source === 'hand' ? document.querySelector('#detail .side-title').textContent : null;
        })()`);
      }
      check(Boolean(named) && named.includes(picked.split(' ').slice(-1)[0]), 'picking a search result names the aircraft', String(named));
      await run("document.getElementById('name-fix-undo').click(); true");
      await wait(4000);
    } else {
      await run("[...document.querySelectorAll('.name-fix-typed button')].find((b) => b.textContent.trim() === 'Cancel').click(); true");
    }
  }

  // ---- Yoke or stick: the filter, then changing one by hand and back.
  const kinds = await run(`(() => {
    const facet = [...document.querySelectorAll('.facet')].find((node) => /^Controls/.test(node.textContent.trim()));
    return facet ? facet.textContent : null;
  })()`);
  check(Boolean(kinds) && /Yoke/.test(kinds) && /Stick/.test(kinds), 'aircraft have a Controls filter with yoke and stick');

  await run("__qv.close('detail')");
  await wait(600);
  const yokeCard = await run(`(() => {
    const card = [...document.querySelectorAll('.card')].find((node) => (node.querySelector('.card-control') || {}).textContent === 'Yoke');
    if (!card) return null;
    card.click();
    return card.dataset.id;
  })()`);
  check(Boolean(yokeCard), 'a card says Yoke');
  if (yokeCard) {
    await wait(800);
    const badge = () => run(`(document.querySelector('.card[data-id="' + CSS.escape(${JSON.stringify(yokeCard)}) + '"] .card-control') || {}).textContent`);
    const until = async (want) => {
      for (let i = 0; i < 40; i += 1) {
        await wait(500);
        if ((await badge()) === want) return true;
      }
      return false;
    };
    const pick = async (label) => {
      await run("document.getElementById('control-choice').click(); true");
      await wait(500);
      return run(`(() => {
        const option = [...document.querySelectorAll('[role=option]')].find((node) => node.textContent.trim() === ${JSON.stringify(label)});
        if (option) option.click();
        return Boolean(option);
      })()`);
    };
    check((await pick('Stick (center)')) && (await until('Stick')), 'the control can be set by hand');
    check((await pick('Let the app decide')) && (await until('Yoke')), 'and handed back to the app');
  }

  const rejections = await run('window.__rejections || []').catch(() => []);
  check(errors.length === 0 && rejections.length === 0, 'no renderer errors', [...errors, ...rejections].slice(0, 3).join(' | '));

  console.log(problems.length ? `UI CHECKS FAILED (${problems.length})` : 'UI CHECKS OK');
  app.exit(problems.length ? 1 : 0);
}).catch((err) => {
  // Without this a throw above leaves the window open and the run hanging.
  console.error('UI CHECKS FAILED:', err.message);
  app.exit(1);
});
