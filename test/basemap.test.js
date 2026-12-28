'use strict';

// The drawn map under the airports: its packed data, and which labels fit.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const UI = path.join(__dirname, '..', 'ui');
const load = (file) => import(pathToFileURL(path.join(UI, 'lib', file)));
const data = JSON.parse(fs.readFileSync(path.join(UI, 'data', 'basemap.json'), 'utf8'));

test('a packed line comes back where it was', async () => {
  const { packRing, unpackRing } = await load('basemap.mjs');
  const ring = [[10, 20], [10.5, 19.25], [500, 0]];
  assert.deepEqual(unpackRing(packRing(ring)), ring);
});

test('doubling the scale is one zoom level', async () => {
  const { mapZoom } = await load('basemap.mjs');
  assert.equal(mapZoom(4) - mapZoom(2), 1);
});

test('labels never overlap each other or a marker, and the important one stays', async () => {
  const { placeLabels } = await load('basemap.mjs');
  const label = (name, x, y) => ({ name, x, y, w: 40, h: 12 });
  const placed = placeLabels([label('big', 100, 100), label('small', 110, 104), label('free', 200, 100), label('marked', 300, 100)], [[295, 95, 325, 110]], 400, 300);
  assert.deepEqual(placed.map((l) => l.name), ['big', 'free']);
  assert.equal(placeLabels([label('outside', 390, 100)], [], 400, 300).length, 0, 'none cut off at the edge');
});

/** Whether a place is inside a layer's polygons, holes left out. */
async function inside(layer, lat, lon) {
  const { unpackRing } = await load('basemap.mjs');
  const { project } = await load('map.mjs');
  const [px, py] = project(lat, lon);
  return layer.some(([, ...rings]) => {
    let hit = false;
    for (const ring of rings.map(unpackRing)) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
      }
    }
    return hit;
  });
}

const LAKES = { Superior: [47.7, -87.5], Michigan: [43.5, -87], Huron: [44.8, -82.3], Erie: [42.2, -81.2], Ontario: [43.6, -77.8], Victoria: [-1, 33] };

test('the big lakes are water at every zoom', async () => {
  for (const [name, at] of Object.entries(LAKES)) {
    for (const level of ['coarse', 'fine']) assert.ok(await inside(data[level].lakes, ...at), `${name}, ${level}`);
  }
});

test('land and sea are where they should be', async () => {
  for (const level of ['coarse', 'fine']) {
    assert.ok(await inside(data[level].land, 39, -98), `Kansas, ${level}`);
    assert.ok(!(await inside(data[level].lakes, 39, -98)), `Kansas is dry, ${level}`);
    assert.ok(!(await inside(data[level].land, 40, -40)), `Atlantic, ${level}`);
  }
});

test('countries, states, cities and lakes are named in the right place', async () => {
  const { project } = await load('map.mjs');
  for (const [kind, name, lat, lon] of [
    ['country', 'Canada', 60, -100],
    ['state', 'Colorado', 39, -105.5],
    ['city', 'Denver', 39.74, -104.98],
    ['water', 'Lake Superior', 47.7, -87.5],
  ]) {
    const [x, y] = project(lat, lon);
    assert.ok(data.labels.some((l) => l[0] === kind && l[1] === name && Math.hypot(l[2] - x, l[3] - y) < 20), name);
  }
});

test('state lines are complete, whatever kind the source calls them', async () => {
  const { unpackRing } = await load('basemap.mjs');
  const { project } = await load('map.mjs');
  // Wyoming and Nebraska, Indiana and Ohio, Nevada and Utah.
  for (const [lat, lon] of [[42, -104.053], [40.5, -84.803], [39, -114.05]]) {
    const [px, py] = project(lat, lon);
    for (const level of ['coarse', 'fine']) {
      const near = data[level].states.some(([, ...lines]) =>
        lines.map(unpackRing).some((line) =>
          line.slice(1).some(([bx, by], i) => {
            const [ax, ay] = line[i];
            const [dx, dy] = [bx - ax, by - ay];
            const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
            return Math.hypot(ax + t * dx - px, ay + t * dy - py) < 0.15;
          }),
        ),
      );
      assert.ok(near, `${lat}, ${lon}, ${level}`);
    }
  }
});
