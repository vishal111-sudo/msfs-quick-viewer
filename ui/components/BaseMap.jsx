import React, { useLayoutEffect, useRef, useSyncExternalStore } from 'react';

import data from '../data/basemap.json';
import { DETAIL_ZOOM, mapZoom, placeLabels, unpackRing } from '../lib/basemap.mjs';
import { drawTerrain } from '../lib/terrain-tiles.js';
import { resolvedTheme, subscribeTheme } from '../lib/ui.js';

// Shapes become canvas paths the first time they are on screen, and keep
// them: panning then only moves what is already built.
const LEVELS = Object.fromEntries(
  ['coarse', 'fine'].map((level) => [
    level,
    Object.fromEntries(
      Object.entries(data[level]).map(([layer, shapes]) => [layer, shapes.map(([from, ...rings]) => ({ from, rings, path: null, box: null }))]),
    ),
  ]),
);

function build(shape, closed) {
  const path = new Path2D();
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const packed of shape.rings) {
    unpackRing(packed).forEach(([x, y], i) => {
      if (i) path.lineTo(x, y);
      else path.moveTo(x, y);
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x);
      box[3] = Math.max(box[3], y);
    });
    if (closed) path.closePath();
  }
  shape.path = path;
  shape.box = box;
  shape.rings = null;
}

const probe = new OffscreenCanvas(1, 1).getContext('2d');

/** Whether a place in world units is dry land, lakes counted as water. */
export function isLand(wx, wy) {
  const within = (layer) =>
    LEVELS.fine[layer].some((shape) => {
      if (!shape.path) build(shape, true);
      const { box } = shape;
      return wx >= box[0] && wx <= box[2] && wy >= box[1] && wy <= box[3] && probe.isPointInPath(shape.path, wx, wy, 'evenodd');
    });
  return within('land') && !within('lakes');
}

const FONT = "'Segoe UI Variable Text', 'Segoe UI', sans-serif";
const LABELS = {
  country: { font: `600 13px ${FONT}`, color: '--map-label', height: 16 },
  state: { font: `12px ${FONT}`, color: '--map-label-soft', height: 15 },
  city: { font: `12px ${FONT}`, color: '--map-label', height: 15 },
  water: { font: `italic 12px ${FONT}`, color: '--map-label-water', height: 15 },
};
const DOT = 7; // from a city's dot to its name

const widths = new Map();
function widthOf(context, kind, name) {
  const key = `${kind}|${name}`;
  if (!widths.has(key)) {
    context.font = LABELS[kind].font;
    widths.set(key, context.measureText(name).width);
  }
  return widths.get(key);
}

function draw(canvas, view, size, taken, theme, terrain) {
  const ratio = window.devicePixelRatio || 1;
  const [width, height] = [Math.round(size.width * ratio), Math.round(size.height * ratio)];
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  const css = getComputedStyle(canvas);
  const color = (name) => css.getPropertyValue(name).trim();
  const context = canvas.getContext('2d');
  const { k } = view;
  const zoom = mapZoom(k);
  const level = LEVELS[zoom < DETAIL_ZOOM ? 'coarse' : 'fine'];

  // World units from here on; a line width in pixels is divided by the scale.
  const toWorld = () => context.setTransform(k * ratio, 0, 0, k * ratio, view.x * ratio, view.y * ratio);
  const everywhere = (paintAll) => {
    context.setTransform(1, 0, 0, 1, 0, 0);
    paintAll();
    context.globalCompositeOperation = 'source-over';
    toWorld();
  };
  everywhere(() => context.clearRect(0, 0, width, height));
  const [left, top] = [-view.x / k, -view.y / k];
  const [right, bottom] = [left + size.width / k, top + size.height / k];
  const paint = (layer, closed, style) => {
    if (style.fill) context.fillStyle = color(style.fill);
    if (style.line) {
      context.strokeStyle = color(style.line);
      context.lineWidth = style.width / k;
      context.setLineDash((style.dash || []).map((v) => v / k));
    }
    for (const shape of level[layer]) {
      if (shape.from > zoom + 0.3) continue;
      if (!shape.path) build(shape, closed);
      const { box } = shape;
      if (box[0] > right || box[2] < left || box[1] > bottom || box[3] < top) continue;
      if (style.fill) context.fill(shape.path, 'evenodd');
      if (style.line) context.stroke(shape.path);
    }
  };
  context.lineJoin = 'round';
  // Land first, terrain only where there is land, then water behind it all.
  paint('land', true, { fill: '--map-land' });
  if (terrain) {
    everywhere(() => {
      context.globalCompositeOperation = 'source-atop';
      drawTerrain(context, view, size, ratio, theme);
    });
  }
  everywhere(() => {
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = color('--map-water');
    context.fillRect(0, 0, width, height);
  });
  paint('land', true, { line: '--map-shore', width: 0.8 });
  paint('rivers', false, { line: '--map-river', width: 0.8 });
  paint('states', false, { line: '--map-state', width: 0.8 });
  paint('lakes', true, { fill: '--map-water', line: '--map-shore', width: 0.8 });
  paint('borders', false, { line: '--map-border', width: 1.2 });
  paint('disputed', false, { line: '--map-border', width: 1.2, dash: [4, 3] });
  context.setLineDash([]);

  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  const wanted = [];
  for (const [kind, name, wx, wy, from, to] of data.labels) {
    if (from > zoom || to < zoom) continue;
    const [x, y] = [wx * k + view.x, wy * k + view.y];
    if (x < 0 || y < 0 || x > size.width || y > size.height) continue;
    const w = widthOf(context, kind, name);
    const h = LABELS[kind].height;
    // A city's box holds its dot too; other names sit centred on their place.
    wanted.push(kind === 'city' ? { kind, name, x: x - 3, y: y - h / 2, w: w + DOT + 3, h } : { kind, name, x: x - w / 2, y: y - h / 2, w, h });
  }
  context.textBaseline = 'middle';
  context.lineWidth = 3;
  context.strokeStyle = color('--map-halo');
  for (const { kind, name, x, y, h } of placeLabels(wanted, taken, size.width, size.height)) {
    context.font = LABELS[kind].font;
    context.fillStyle = color(LABELS[kind].color);
    const start = kind === 'city' ? x + 3 + DOT : x;
    if (kind === 'city') {
      context.beginPath();
      context.arc(x + 3, y + h / 2, 2, 0, Math.PI * 2);
      context.fill();
    }
    if (kind !== 'water') context.strokeText(name, start, y + h / 2);
    context.fillText(name, start, y + h / 2);
  }
}

/**
 * @param {number[][]} props.taken screen boxes the airports use, kept free of names
 * @param {number} props.arrived changes when more terrain can be drawn
 */
export function BaseMap({ view, size, taken, terrain, arrived }) {
  const canvas = useRef(null);
  const theme = useSyncExternalStore(subscribeTheme, resolvedTheme);
  useLayoutEffect(() => draw(canvas.current, view, size, taken, theme, terrain), [view, size, taken, theme, terrain, arrived]);
  return <canvas ref={canvas} className={`map-land${terrain ? ' terrain' : ''}`} aria-hidden="true" />;
}
