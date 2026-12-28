'use strict';

// Developer check of the UI against the real library: shelves, search inside
// families, filters, keyboard and right-click, scenery tiers and the map's
// stock airport layer, and naming or re-controlling an aircraft by hand then
// undoing it.
//   npx electron scripts/ui-checks.js
//
// Runs on a copy of the profile (see profile.js), so the name it saves and
// undoes never touches the real one.

const path = require('node:path');

const { app, BrowserWindow } = require('electron');

const { useProfileCopy } = require('./profile');
const { libraryReady } = require('./ready');

// Another window in front must not slow this one down: Chromium pauses timers
// and painting in a covered window, and the checks below would miss.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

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
    title: () => (document.getElementById('version-name') || {}).textContent,
    cards: () => [...document.querySelectorAll('.content .card')],
    versions: (card) => parseInt((card.querySelector('.card-badge') || {}).textContent, 10) || 1,
    // Opens the folded details of the page that is showing.
    unfold() {
      const head = document.querySelector('.page .fold-head[aria-expanded=false]');
      if (head) head.click();
      return Boolean(head);
    },
  };
  true
`;

app.whenReady().then(async () => {
  await wait(800);
  const win = BrowserWindow.getAllWindows()[0];
  const run = (code) => win.webContents.executeJavaScript(code);
  const key = async (keyCode, modifiers = []) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    if (keyCode === 'Enter') win.webContents.sendInputEvent({ type: 'char', keyCode });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    await wait(350);
  };
  const search = async (text) => {
    await run(`__qv.type('search', ${JSON.stringify(text)})`);
    await wait(500);
  };
  const filterText = async (label) => {
    await run("document.getElementById('open-filters').click(); true");
    await wait(400);
    const text = await run(`(() => {
      const facet = [...document.querySelectorAll('.facet')].find((node) => node.querySelector('h3').textContent === ${JSON.stringify(label)});
      return facet ? facet.textContent : null;
    })()`);
    await key('Escape');
    return text;
  };
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 3) errors.push(message);
  });

  await libraryReady(win);
  if (!(await run("document.querySelectorAll('.card').length"))) throw new Error('the library did not load in time');
  await run(HELPERS);
  win.focus();

  // ---- Shelves: every aircraft on one card, and "See all".
  const library = await run(`(() => {
    const cards = __qv.cards();
    return {
      cards: cards.length,
      shown: Number(document.getElementById('result-count').dataset.shown),
      onCards: cards.reduce((sum, card) => sum + __qv.versions(card), 0),
      families: new Set(cards.map((card) => card.dataset.family)).size,
      tip: document.getElementById('result-count').title,
    };
  })()`);
  check(
    library.cards === library.shown && library.families === library.cards && library.onCards === parseInt(library.tip, 10),
    'every aircraft is on exactly one card',
    `${library.onCards} aircraft on ${library.cards} cards`,
  );
  await run("document.querySelector('.shelf-all').click(); true");
  await wait(400);
  check(await run("Boolean(document.getElementById('grid') && document.getElementById('shelf-back')) && !document.getElementById('shelves')"), '"See all" opens one shelf as a grid');
  await run("document.getElementById('shelf-back').click(); true");
  await wait(400);
  check(await run("Boolean(document.getElementById('shelves'))"), 'and back to the shelves');

  // ---- Keyboard: arrows, Enter, Escape back to the same card and place.
  await run("(() => { document.querySelectorAll('.shelf')[2].scrollIntoView(); document.querySelectorAll('.shelf')[2].querySelector('.card').focus(); return true; })()");
  const start = await run('({ id: document.activeElement.dataset.id, top: document.querySelector(".content").scrollTop })');
  await key('Right');
  const moved = await run('document.activeElement.dataset.id');
  check(Boolean(moved) && moved !== start.id, 'an arrow key moves along the shelf');
  await key('Enter');
  await wait(500);
  check(await run("Boolean(document.getElementById('detail'))"), 'Enter opens the aircraft page');
  await key('Escape');
  const back = await run('({ page: Boolean(document.getElementById("detail")), id: document.activeElement.dataset.id, top: document.querySelector(".content").scrollTop })');
  check(!back.page && back.id === moved && Math.abs(back.top - start.top) < 5, 'Escape goes back to the same card and place');

  // ---- Right-click.
  const spot = await run("(() => { const r = document.activeElement.getBoundingClientRect(); return { x: Math.round(r.left + 40), y: Math.round(r.top + 40) }; })()");
  win.webContents.sendInputEvent({ type: 'mouseDown', button: 'right', clickCount: 1, ...spot });
  win.webContents.sendInputEvent({ type: 'mouseUp', button: 'right', clickCount: 1, ...spot });
  win.webContents.sendInputEvent({ type: 'contextMenu', ...spot });
  await wait(600);
  const menu = await run("[...document.querySelectorAll('.menu .menu-item')].map((node) => node.textContent.trim()).join('|')");
  check(/^Open\|Open folder\|Set photo/.test(menu) && /Yoke or stick/.test(menu), 'right-click opens a menu', menu.replace(/[^\x20-\x7e]/g, ''));
  await key('Escape');

  // ---- Search looks inside a family and opens the version it found.
  await run("__qv.cards().find((card) => __qv.versions(card) > 2).click(); true");
  await wait(700);
  await run("(() => { const v = [...document.querySelectorAll('.versions .card')]; v[v.length - 1].click(); return true; })()");
  await wait(400);
  await run('__qv.unfold()');
  await wait(200);
  const wanted = await run('__qv.title()');
  await key('Escape');
  await search(wanted);
  const hit = await run(`(() => {
    const card = __qv.cards().find((node) => node.querySelector('.card-title').textContent === ${JSON.stringify(wanted)});
    if (card) card.click();
    return Boolean(card) && Boolean(document.getElementById('grid'));
  })()`);
  await wait(600);
  await run('__qv.unfold()');
  await wait(200);
  check(hit && (await run('__qv.title()')) === wanted, 'a search shows and opens the matching version', wanted);
  await key('Escape');
  await search('');

  // ---- Filters: one from the flyout becomes a chip, and comes off again.
  await run("document.getElementById('open-filters').click(); true");
  await wait(400);
  await run("document.querySelector('.facet-option').click(); true");
  await key('Escape');
  const filtered = await run("({ chips: document.querySelectorAll('.chip').length, grid: Boolean(document.getElementById('grid')), shown: Number(document.getElementById('result-count').dataset.shown) })");
  check(filtered.chips === 1 && filtered.grid && filtered.shown < library.shown, 'a filter shows as a chip over one grid', `${filtered.shown} cards`);
  await run("document.querySelector('.chip').click(); true");
  await wait(300);
  check((await run("Number(document.getElementById('result-count').dataset.shown)")) === library.shown, 'removing the chip brings everything back');
  await run("__qv.press('hardware', 'Yoke')");
  await wait(400);
  check(await run("Boolean(document.getElementById('shelves')) && __qv.cards().every((card) => (card.querySelector('.card-control') || {}).textContent === 'Yoke')"), 'the Yoke switch keeps the shelves and shows only yokes');
  await run("__qv.press('hardware', 'All')");
  await wait(300);

  // ---- Scenery: the stock airport under each add-on airport.
  await run("document.getElementById('nav-scenery').click(); true");
  await wait(1000);
  await run("__qv.press('scenery-view', 'Photos')");
  await wait(800);
  const tiers = await filterText('Stock airport');
  check(Boolean(tiers) && /Handcrafted/.test(tiers) && /Generated/.test(tiers), 'scenery has a Stock airport filter with both tiers');

  const tierLine = await run(`(async () => {
    for (const card of __qv.cards().slice(0, 60)) {
      card.click();
      await new Promise((resolve) => setTimeout(resolve, 150));
      const tier = document.querySelector('#scenery-detail [data-tier]');
      const text = tier && tier.textContent;
      document.querySelector('.page-back').click();
      await new Promise((resolve) => setTimeout(resolve, 100));
      if (text) return text;
    }
    return null;
  })()`);
  check(Boolean(tierLine) && /^Without it: (handcrafted|generated) stock airport$/.test(tierLine), 'an airport page says what the sim shows without the add-on', tierLine || 'none found');

  // ---- Map: something is drawn, water and land apart.
  await run("__qv.press('scenery-view', 'Map')");
  await wait(1200);
  const colors = await run(`(() => {
    const canvas = document.querySelector('canvas.map-land');
    if (!canvas) return 0;
    const { data } = canvas.getContext('2d').getImageData(0, Math.round(canvas.height / 2), canvas.width, 1);
    const seen = {};
    for (let i = 0; i < data.length; i += 4) seen[[data[i], data[i + 1], data[i + 2]]] = (seen[[data[i], data[i + 1], data[i + 2]]] || 0) + 1;
    return Object.values(seen).filter((n) => n > canvas.width / 20).length;
  })()`);
  check(colors >= 2, 'the map draws land and water');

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

  // ---- Map: terrain colours the land, and the pointer reads its height.
  const landColors = () => run(`(() => {
    const canvas = document.querySelector('canvas.map-land');
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    const seen = new Set();
    for (let i = 0; i < data.length; i += 400) seen.add(data[i] * 65536 + data[i + 1] * 256 + data[i + 2]);
    return seen.size;
  })()`);
  const plain = await landColors();
  await run("document.getElementById('toggle-terrain').click(); true");
  await wait(6000);
  const coloured = await landColors();
  check(coloured > plain * 2, 'terrain colours the land', `${plain} -> ${coloured} colours`);
  const reading = await run(`(() => {
    const map = document.getElementById('scenery-map');
    const box = map.getBoundingClientRect();
    const seen = new Set();
    for (let i = 1; i < 40; i += 1) {
      map.dispatchEvent(new PointerEvent('pointermove', { clientX: box.left + (box.width * i) / 40, clientY: box.top + box.height * 0.5, bubbles: true }));
      seen.add(document.getElementById('ground-height').textContent);
    }
    return [...seen];
  })()`);
  check(reading.includes('Water') && reading.some((text) => /^Ground here: [\d,]+ ft$/.test(text)), 'the pointer reads the ground height', reading.slice(0, 3).join(' | '));
  await run("document.getElementById('toggle-terrain').click(); true");
  await wait(500);
  check((await landColors()) < plain * 1.5, 'terrain turns off');
  await run("document.getElementById('nav-aircraft').click(); true");
  await wait(800);

  // ---- Naming a stock aircraft by hand, then undoing it.
  const target = await run(`(async () => {
    for (const card of __qv.cards()) {
      card.click();
      await new Promise((resolve) => setTimeout(resolve, 150));
      __qv.unfold();
      await new Promise((resolve) => setTimeout(resolve, 150));
      const note = document.querySelector('#detail #identified-note');
      if (note && note.dataset.source && note.dataset.source !== 'hand') {
        return { id: card.dataset.id, source: note.dataset.source, name: __qv.title() };
      }
      document.querySelector('.page-back').click();
      await new Promise((resolve) => setTimeout(resolve, 100));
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
    // Saving rescans quietly; the page stays on the same aircraft.
    let renamed = null;
    for (let i = 0; i < 40 && !renamed; i += 1) {
      await wait(500);
      renamed = await run(`(() => {
        const note = document.querySelector('#detail #identified-note');
        return note && note.dataset.source === 'hand' ? __qv.title() : null;
      })()`);
    }
    check(renamed === 'Testmaker Test Name By Hand', 'a typed name replaces the old one', String(renamed));

    await run("document.getElementById('name-fix-undo').click(); true");
    let restored = null;
    for (let i = 0; i < 40 && !restored; i += 1) {
      await wait(500);
      restored = await run(`(() => {
        const note = document.querySelector('#detail #identified-note');
        return note && note.dataset.source !== 'hand' ? __qv.title() : null;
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
          return note && note.dataset.source === 'hand' ? __qv.title() : null;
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
  await run("(() => { const back = document.querySelector('.page-back'); if (back) back.click(); return true; })()");
  await wait(400);
  const kinds = await filterText('Controls');
  check(Boolean(kinds) && /Yoke/.test(kinds) && /Stick/.test(kinds), 'aircraft have a Controls filter with yoke and stick');

  const yokeCard = await run(`(() => {
    const card = __qv.cards().find((node) => __qv.versions(node) === 1 && (node.querySelector('.card-control') || {}).textContent === 'Yoke');
    if (!card) return null;
    card.click();
    return card.dataset.id;
  })()`);
  check(Boolean(yokeCard), 'a card says Yoke');
  if (yokeCard) {
    await wait(500);
    await run('__qv.unfold()');
    await wait(200);
    const badge = () => run(`(document.querySelector('.content .card[data-id="' + CSS.escape(${JSON.stringify(yokeCard)}) + '"] .card-control') || {}).textContent`);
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
