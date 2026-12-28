'use strict';

// Terrain: the height tiles kept on disk, and how heights become a picture.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { TerrainCache } = require('../src/main/terrain');

const load = (file) => import(pathToFileURL(path.join(__dirname, '..', 'ui', 'lib', file)));
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('tile')]);

function cache(t, reply, options) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msfsqv-terrain-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const asked = [];
  const fetch = async (url) => {
    asked.push(url);
    return reply();
  };
  return { dir, asked, tiles: new TerrainCache(dir, { fetch, ...options }) };
}
const ok = (body) => () => new Response(body);

test('a tile is fetched once, then read from disk', async (t) => {
  const { tiles, asked } = cache(t, ok(PNG));
  assert.deepEqual(Buffer.from(await tiles.get(3, 1, 2)), PNG);
  assert.deepEqual(Buffer.from(await tiles.get(3, 1, 2)), PNG);
  assert.equal(asked.length, 1);
  assert.match(asked[0], /^https:\/\/[^?]+\/3\/1\/2\.png$/, 'the address holds the tile and nothing else');
});

test('two requests at once for one tile make one download', async (t) => {
  const { tiles, asked } = cache(t, ok(PNG));
  await Promise.all([tiles.get(3, 1, 2), tiles.get(3, 1, 2)]);
  assert.equal(asked.length, 1);
});

test('with the network off, only saved tiles are given', async (t) => {
  const { tiles, asked } = cache(t, ok(PNG));
  assert.equal(await tiles.get(3, 1, 2, { online: false }), null);
  assert.equal(asked.length, 0);
  await tiles.get(3, 1, 2);
  assert.ok(await tiles.get(3, 1, 2, { online: false }));
});

test('a tile that does not exist is never asked for', async (t) => {
  const { tiles, asked } = cache(t, ok(PNG));
  for (const bad of [[3, 8, 0], [3, 0, -1], [40, 0, 0], ['../x', 0, 0], [1, 0.5, 0]]) assert.equal(await tiles.get(...bad), null);
  assert.equal(asked.length, 0);
});

test('an error or something that is not a picture is not saved', async (t) => {
  for (const reply of [() => new Response('no', { status: 503 }), ok('<html>'), () => { throw new Error('offline'); }]) {
    const { tiles, dir } = cache(t, reply);
    assert.equal(await tiles.get(3, 1, 2), null);
    assert.equal(fs.readdirSync(dir).length, 0);
  }
});

test('the saved tiles can be counted, cleared, and never outgrow their limit', async (t) => {
  const { tiles, dir } = cache(t, ok(PNG), { limit: PNG.length * 2 });
  for (const x of [0, 1, 2]) await tiles.get(3, x, 0);
  fs.utimesSync(path.join(dir, '3-0-0.png'), new Date(1000), new Date(1000));
  await tiles.prune();
  assert.deepEqual(await tiles.size(), { files: 2, bytes: PNG.length * 2 });
  assert.ok(!fs.existsSync(path.join(dir, '3-0-0.png')), 'the oldest goes first');
  await tiles.clear();
  assert.deepEqual(await tiles.size(), { files: 0, bytes: 0 });
});

test('pixels decode to metres', async () => {
  const { heightsFrom } = await load('terrain.mjs');
  // Terrarium: red * 256 + green + blue / 256 - 32768.
  assert.deepEqual([...heightsFrom(new Uint8ClampedArray([128, 0, 0, 255, 162, 144, 0, 255, 127, 156, 0, 255]))], [0, 8848, -100]);
});

test('higher ground takes the colour of its height, and flat ground is not shaded', async () => {
  const { TINTS, shade } = await load('terrain.mjs');
  for (const { feet, dark, light } of TINTS) {
    const heights = new Int16Array(16).fill(Math.round(feet / 3.28084));
    for (const [theme, want] of [['dark', dark], ['light', light]]) {
      const pixels = shade(heights, 4, 30, theme);
      want.forEach((value, i) => assert.ok(Math.abs(pixels[i] - value) <= 1, `${feet} ft, ${theme}`));
      assert.equal(pixels[3], 255);
    }
  }
});

test('slopes facing the light, up and to the left, are brighter', async () => {
  const { shade } = await load('terrain.mjs');
  const slope = (rise) => Int16Array.from({ length: 64 }, (_, i) => 500 + rise * ((i % 8) + Math.floor(i / 8)));
  const middle = 4 * (8 * 4 + 4);
  const flat = shade(slope(0), 8, 100, 'dark')[middle];
  assert.ok(shade(slope(20), 8, 100, 'dark')[middle] > flat);
  assert.ok(shade(slope(-20), 8, 100, 'dark')[middle] < flat);
});

test('the tiles in view cover the window and stay on the map', async () => {
  const { tilesInView, tileZoom } = await load('terrain.mjs');
  const { fitWorld, zoomAt } = await load('map.mjs');
  const [w, h] = [1300, 750];
  let view = fitWorld(w, h);
  for (let step = 0; step < 30; step += 1) {
    const z = tileZoom(view.k);
    const tiles = tilesInView(view, w, h, z);
    const side = (1000 / 2 ** z) * view.k;
    assert.ok(tiles.length > 0 && tiles.length < 70, `${tiles.length} tiles`);
    assert.ok(tiles.every(([x, y]) => x >= 0 && y >= 0 && x < 2 ** z && y < 2 ** z));
    assert.ok(Math.min(...tiles.map(([x]) => x)) * side + view.x <= 0);
    assert.ok((Math.max(...tiles.map(([x]) => x)) + 1) * side + view.x >= w - 0.001);
    view = zoomAt(view, 1.25, 400, 300, w, h);
  }
});
