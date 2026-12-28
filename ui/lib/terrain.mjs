// Turning ground heights into the terrain picture. Plain functions, tested in
// test/terrain.test.js; terrain-tiles.js does the loading.

import { mapZoom } from './basemap.mjs';
import { WORLD } from './map.mjs';

export const TILE = 256;
export const FEET = 3.28084;
const DEEPEST = 10;

/** Colour by height above sea level; heights between two are blended. */
export const TINTS = [
  { feet: 0, dark: [42, 62, 50], light: [212, 229, 198] },
  { feet: 1000, dark: [62, 78, 54], light: [231, 236, 196] },
  { feet: 3000, dark: [102, 96, 60], light: [240, 222, 170] },
  { feet: 6000, dark: [126, 90, 58], light: [222, 184, 134] },
  { feet: 10000, dark: [140, 114, 102], light: [198, 162, 140] },
  { feet: 15000, dark: [198, 198, 202], light: [250, 250, 252] },
];

/** Terrarium pixels (RGBA) to whole metres. */
export function heightsFrom(pixels) {
  const heights = new Int16Array(pixels.length / 4);
  for (let i = 0; i < heights.length; i += 1) {
    heights[i] = Math.round(pixels[i * 4] * 256 + pixels[i * 4 + 1] + pixels[i * 4 + 2] / 256 - 32768);
  }
  return heights;
}

function tint(feet, theme) {
  const above = TINTS.findIndex((stop) => stop.feet > feet);
  if (above === 0) return TINTS[0][theme];
  if (above === -1) return TINTS[TINTS.length - 1][theme];
  const [low, high] = [TINTS[above - 1], TINTS[above]];
  const t = (feet - low.feet) / (high.feet - low.feet);
  return low[theme].map((value, i) => value + (high[theme][i] - value) * t);
}

// Every whole metre up to the last tint, so a pixel is a lookup.
const RAMPS = {};
function ramp(theme) {
  RAMPS[theme] ||= Array.from({ length: Math.ceil(TINTS[TINTS.length - 1].feet / FEET) + 1 }, (_, metres) => tint(metres * FEET, theme));
  return RAMPS[theme];
}

/** Light from the upper left, half way up the sky: how maps are usually lit. */
const LIGHT = Math.SQRT1_2;

/**
 * A square of heights as an RGBA picture: tinted by height, shaded by slope.
 *
 * @param {number} metres ground distance across one pixel; smaller makes
 *   slopes look steeper
 */
export function shade(heights, side, metres, theme) {
  const colors = ramp(theme);
  const pixels = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y += 1) {
    const [up, down] = [Math.max(0, y - 1), Math.min(side - 1, y + 1)];
    for (let x = 0; x < side; x += 1) {
      const [left, right] = [Math.max(0, x - 1), Math.min(side - 1, x + 1)];
      const height = heights[y * side + x];
      const east = (heights[y * side + right] - heights[y * side + left]) / ((right - left) * metres);
      const south = (heights[down * side + x] - heights[up * side + x]) / ((down - up) * metres);
      const lit = (LIGHT + (east + south) / 2) / Math.sqrt(1 + east * east + south * south);
      const gain = Math.max(0.45, Math.min(1.35, 1 + (lit - LIGHT) * 1.1));
      const color = colors[Math.max(0, Math.min(colors.length - 1, height))];
      const at = (y * side + x) * 4;
      pixels[at] = color[0] * gain;
      pixels[at + 1] = color[1] * gain;
      pixels[at + 2] = color[2] * gain;
      pixels[at + 3] = 255;
    }
  }
  return pixels;
}

/**
 * Ground distance across one pixel of a tile. Far out, a pixel covers so much
 * ground that the Alps are flat, so slopes are exaggerated more the further out.
 */
export function pixelSpan(z, y) {
  const latitude = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z)));
  const ground = (40075017 * Math.cos(latitude)) / (TILE * 2 ** z);
  return ground / (2 * 1.5 ** (DEEPEST - z));
}

/** The tile level whose pixels are nearest to the screen's. */
export function tileZoom(k) {
  return Math.max(0, Math.min(DEEPEST, Math.round(mapZoom(k))));
}

/** [x, y] of every tile that touches the window. */
export function tilesInView(view, width, height, z) {
  const count = 2 ** z;
  const side = (WORLD / count) * view.k;
  const range = (offset, length) => [Math.max(0, Math.floor(-offset / side)), Math.min(count - 1, Math.floor((length - offset) / side))];
  const [left, right] = range(view.x, width);
  const [top, bottom] = range(view.y, height);
  const tiles = [];
  for (let y = top; y <= bottom; y += 1) for (let x = left; x <= right; x += 1) tiles.push([x, y]);
  return tiles;
}
