'use strict';

// Rebuilds ui/data/basemap.json, the map behind the scenery airports.
//
//   node scripts/build-map.js <folder>
//
// The folder holds these GeoJSON files from Natural Earth, public domain:
// https://github.com/nvkelso/natural-earth-vector/tree/master/geojson
// Everything is projected, thinned to what the closest zoom can show, and
// packed. Zooms are Natural Earth's own hints for when to show a thing.

const fs = require('node:fs');
const path = require('node:path');

const FOLDER = process.argv[2];
const OUT = path.join(__dirname, '..', 'ui', 'data', 'basemap.json');
const CLOSEST_ZOOM = 9;
// How far a line may stray, in world units: under a pixel at its own zooms.
const LEVELS = { coarse: { stray: 0.09, zoom: 5 }, fine: { stray: 0.01, zoom: CLOSEST_ZOOM } };

const read = (name) => JSON.parse(fs.readFileSync(path.join(FOLDER, `ne_10m_${name}.geojson`), 'utf8')).features.filter((f) => f.geometry);

/** Natural Earth writes its field names in either case. */
function field(feature, name) {
  const { properties } = feature;
  return properties[name] ?? properties[name.toUpperCase()] ?? null;
}

/** Douglas-Peucker, without recursion: a coastline has 100,000 points. */
function thin(points, stray) {
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const spans = [[0, points.length - 1]];
  while (spans.length) {
    const [from, to] = spans.pop();
    const [ax, ay] = points[from];
    const [dx, dy] = [points[to][0] - ax, points[to][1] - ay];
    const length = dx * dx + dy * dy;
    let worst = 0;
    let at = 0;
    for (let i = from + 1; i < to; i += 1) {
      const [px, py] = [points[i][0] - ax, points[i][1] - ay];
      const t = length ? Math.max(0, Math.min(1, (px * dx + py * dy) / length)) : 0;
      const off = Math.hypot(px - t * dx, py - t * dy);
      if (off > worst) [worst, at] = [off, i];
    }
    if (worst > stray) {
      keep[at] = 1;
      spans.push([from, at], [at, to]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

async function main() {
  const { project } = await import('../ui/lib/map.mjs');
  const { packRing } = await import('../ui/lib/basemap.mjs');
  const flat = (line) => line.map(([lon, lat]) => project(lat, lon));
  const span = (ring) => Math.max(...[0, 1].map((axis) => ring.reduce((m, p) => Math.max(m, p[axis]), -Infinity) - ring.reduce((m, p) => Math.min(m, p[axis]), Infinity)));

  /** One entry per polygon or line: [zoom, ring, ring...]. */
  function shapes(features, { stray, zoom }, closed) {
    const out = [];
    for (const feature of features) {
      const from = field(feature, 'min_zoom') ?? 0;
      if (from > zoom) continue;
      const { type, coordinates } = feature.geometry;
      const parts = type.startsWith('Multi') ? coordinates : [coordinates];
      for (const part of parts) {
        const rings = (closed ? part : [part])
          .map(flat)
          .filter((ring) => !closed || span(ring) > stray * 2)
          .map((ring) => thin(ring, stray))
          .filter((ring) => ring.length >= (closed ? 4 : 2));
        if (rings.length) out.push([from, ...rings.map(packRing)]);
      }
    }
    return out;
  }

  // Land has no useful zoom of its own; Antarctica is below the shown band.
  const land = read('land').map((f) => ({
    properties: {},
    geometry: {
      type: 'MultiPolygon',
      coordinates: (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).filter((part) => part[0].some(([, lat]) => lat > -60)),
    },
  }));
  const lakes = [...read('lakes'), ...read('lakes_north_america')];
  const rivers = read('rivers_lake_centerlines').filter((f) => field(f, 'featurecla') === 'River');
  const borders = read('admin_0_boundary_lines_land');
  const settled = (f) => /^International/.test(field(f, 'featurecla'));
  // State lines that also part census regions go by other names. Only the
  // "indicators", drawn out at sea, are not wanted.
  const states = read('admin_1_states_provinces_lines').filter((f) => !/indicator/.test(field(f, 'featurecla')));

  const levels = {};
  for (const [name, level] of Object.entries(LEVELS)) {
    levels[name] = {
      land: shapes(land, level, true),
      lakes: shapes(lakes, level, true),
      rivers: shapes(rivers, level, false),
      states: shapes(states, level, false),
      borders: shapes(borders.filter(settled), level, false),
      disputed: shapes(borders.filter((f) => !settled(f)), level, false),
    };
  }

  const labels = [];
  const label = (kind, name, lon, lat, from, to = 99) => {
    if (!name || from > CLOSEST_ZOOM || lat < -60) return;
    labels.push([kind, name, ...project(lat, lon).map((v) => Number(v.toFixed(2))), Number(from.toFixed(1)), to]);
  };
  for (const f of read('admin_0_countries')) {
    label('country', field(f, 'name'), field(f, 'label_x'), field(f, 'label_y'), field(f, 'min_label'), field(f, 'max_label'));
  }
  for (const f of read('admin_1_states_provinces')) {
    label('state', field(f, 'name'), field(f, 'longitude'), field(f, 'latitude'), field(f, 'min_label') ?? 99);
  }
  for (const f of read('populated_places_simple')) {
    label('city', field(f, 'name'), ...f.geometry.coordinates, field(f, 'min_zoom'));
  }
  for (const f of lakes) {
    const parts = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    const ring = parts.reduce((best, part) => (part[0].length > best.length ? part[0] : best), []);
    const middle = (axis) => (Math.min(...ring.map((p) => p[axis])) + Math.max(...ring.map((p) => p[axis]))) / 2;
    label('water', field(f, 'name'), middle(0), middle(1), field(f, 'min_label') ?? 99);
  }
  const order = { country: 0, state: 1, water: 2, city: 3 };
  labels.sort((a, b) => a[4] - b[4] || order[a[0]] - order[b[0]]);

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ ...levels, labels }));
  const points = (level) => Object.entries(level).map(([k, list]) => `${k} ${list.reduce((n, [, ...r]) => n + r.reduce((m, x) => m + x.length / 2, 0), 0)}`).join(', ');
  for (const name of Object.keys(LEVELS)) console.log(name, points(levels[name]));
  console.log(`${labels.length} labels, ${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB`);
}

main().catch((err) => {
  console.error('MAP BUILD FAILED:', err);
  process.exit(1);
});
