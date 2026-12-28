// The terrain tiles on screen: asks the main process for them, a few at a
// time, and keeps the ones used last ready to draw.

import { WORLD } from './map.mjs';
import { TILE, heightsFrom, pixelSpan, shade, tileZoom, tilesInView } from './terrain.mjs';

const AT_ONCE = 6;
const KEPT = 160;
const RETRY_MS = 10000;

const ready = new Map(); // key -> { heights, z, y, pictures }
const failed = new Map(); // key -> when
const loading = new Set();
const listeners = new Set();
let wanted = [];
let told = null;

const keyOf = (z, x, y) => `${z}/${x}/${y}`;

/** Hear about arrivals, several at a time so a full view is not 40 redraws. */
export function onTerrain(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function tell() {
  told ||= setTimeout(() => {
    told = null;
    for (const listener of listeners) listener();
  }, 40);
}

async function load(z, x, y) {
  const key = keyOf(z, x, y);
  loading.add(key);
  try {
    const bytes = await window.api.terrainTile(z, x, y);
    if (!bytes) throw new Error('no tile');
    // The colours are numbers here: nothing may adjust them on the way.
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const context = new OffscreenCanvas(TILE, TILE).getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    image.close();
    ready.set(key, { heights: heightsFrom(context.getImageData(0, 0, TILE, TILE).data), z, y, pictures: {} });
    failed.delete(key);
    while (ready.size > KEPT) ready.delete(ready.keys().next().value);
  } catch {
    failed.set(key, Date.now());
  }
  loading.delete(key);
  tell();
  next();
}

function next() {
  while (loading.size < AT_ONCE && wanted.length) {
    const tile = wanted.shift();
    const key = keyOf(...tile);
    if (!ready.has(key) && !loading.has(key)) load(...tile);
  }
}

function use(key) {
  const tile = ready.get(key);
  if (tile) {
    // Last in is last out.
    ready.delete(key);
    ready.set(key, tile);
  }
  return tile;
}

function pictureOf(tile, theme) {
  if (!tile.pictures[theme]) {
    const canvas = new OffscreenCanvas(TILE, TILE);
    canvas.getContext('2d').putImageData(new ImageData(shade(tile.heights, TILE, pixelSpan(tile.z, tile.y), theme), TILE, TILE), 0, 0);
    tile.pictures[theme] = canvas;
  }
  return tile.pictures[theme];
}

/**
 * Draw the terrain in view and ask for what is missing. Until a tile arrives,
 * the part of a wider one that covers it stands in. The context must be in
 * plain canvas pixels.
 */
export function drawTerrain(context, view, size, ratio, theme) {
  const z = tileZoom(view.k);
  const side = (WORLD / 2 ** z) * view.k;
  const edge = (offset, n) => Math.round((offset + n * side) * ratio);
  const missing = [];
  const now = Date.now();
  for (const [x, y] of tilesInView(view, size.width, size.height, z)) {
    const key = keyOf(z, x, y);
    if (!ready.has(key) && !(now - failed.get(key) < RETRY_MS)) missing.push([z, x, y]);
    for (let up = 0; up <= z; up += 1) {
      const tile = use(keyOf(z - up, x >> up, y >> up));
      if (!tile) continue;
      const part = TILE / 2 ** up;
      const [left, top] = [edge(view.x, x), edge(view.y, y)];
      context.drawImage(
        pictureOf(tile, theme),
        (x % 2 ** up) * part, (y % 2 ** up) * part, part, part,
        left, top, edge(view.x, x + 1) - left, edge(view.y, y + 1) - top,
      );
      break;
    }
  }
  // Middle of the window first; anything scrolled away is forgotten.
  const [cx, cy] = [(size.width / 2 - view.x) / side - 0.5, (size.height / 2 - view.y) / side - 0.5];
  wanted = missing.sort((a, b) => Math.hypot(a[1] - cx, a[2] - cy) - Math.hypot(b[1] - cx, b[2] - cy));
  next();
}

/** Whether nothing in view could be had, so the map can say so. */
export function terrainMissing(view, size) {
  const z = tileZoom(view.k);
  return tilesInView(view, size.width, size.height, z).every(([x, y]) => failed.has(keyOf(z, x, y)));
}

/** Metres above sea level at a place, from the finest tile at hand, or null. */
export function heightAt(wx, wy, k) {
  for (let z = tileZoom(k); z >= 0; z -= 1) {
    const [px, py] = [(wx / WORLD) * 2 ** z, (wy / WORLD) * 2 ** z];
    const tile = ready.get(keyOf(z, Math.floor(px), Math.floor(py)));
    if (tile) return tile.heights[Math.floor((py % 1) * TILE) * TILE + Math.floor((px % 1) * TILE)];
  }
  return null;
}
