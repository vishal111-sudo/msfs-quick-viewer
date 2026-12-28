// The drawn map under the airports: land, lakes, rivers, borders and names.
//
// The geography is Natural Earth at 1:10m, packed by scripts/build-map.js
// into ui/data/basemap.json: whole numbers, each point as the step from the
// one before. Coordinates are the "world" square of map.mjs.

import { WORLD } from './map.mjs';

/** Steps per world unit: about a pixel at the closest zoom. */
const UNIT = 100;

/** Past this zoom the full detail is drawn; before it, a lighter copy. */
export const DETAIL_ZOOM = 4.6;

export function packRing(ring) {
  const packed = [];
  let [px, py] = [0, 0];
  for (const [x, y] of ring) {
    const [qx, qy] = [Math.round(x * UNIT), Math.round(y * UNIT)];
    packed.push(qx - px, qy - py);
    [px, py] = [qx, qy];
  }
  return packed;
}

export function unpackRing(packed) {
  const ring = [];
  let [x, y] = [0, 0];
  for (let i = 0; i < packed.length; i += 2) {
    x += packed[i];
    y += packed[i + 1];
    ring.push([x / UNIT, y / UNIT]);
  }
  return ring;
}

/** The zoom level web maps count in, which Natural Earth's hints are given in. */
export function mapZoom(k) {
  return Math.log2((WORLD * k) / 256);
}

/**
 * Keep the labels that fit, first come first served.
 *
 * @param {{x: number, y: number, w: number, h: number}[]} labels most
 *   important first; x and y are the left and top edge on screen
 * @param {number[][]} taken [left, top, right, bottom] already in use
 */
export function placeLabels(labels, taken, width, height, gap = 3) {
  const boxes = [...taken];
  return labels.filter(({ x, y, w, h }) => {
    if (x < 0 || y < 0 || x + w > width || y + h > height) return false;
    const box = [x - gap, y - gap, x + w + gap, y + h + gap];
    if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) return false;
    boxes.push(box);
    return true;
  });
}
