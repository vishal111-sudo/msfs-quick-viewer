'use strict';

// Yoke or stick: what the pilot holds in each aircraft.
//
// In order:
//   1. what the person said, in the app;
//   2. the aircraft type: the ICAO designator for an add-on, the package slug
//      for a stock aircraft (data/controls.js);
//   3. an add-on's own cockpit files, for a type the list does not have;
//   4. its category, where that settles it: a helicopter has a cyclic.
// Anything else is Unknown.

const fsp = require('node:fs/promises');
const path = require('node:path');

const { KINDS, BY_TYPE, BY_STOCK } = require('./data/controls');

const VERSION = 1;

/** Folders that hold paint, sound or text rather than cockpit behaviour. */
const SKIP_DIR = /^(liveries|texture.*|sound.*|navigation_graph|checklist)$/i;
const MAX_DEPTH = 8;

/**
 * What cockpit behaviour XML says, or null.
 *
 * The bare words prove nothing. The sim's own templates are called
 * `Handling_Yoke` and `YokeHidden` whatever the aircraft has, and "stick"
 * turns up in oil dipsticks and in the joystick of a G1000. A sidestick or a
 * control stick is only ever named for what it is, so those are looked for
 * first; then a yoke under any name but the templates'.
 */
function controlFromText(text) {
  const xml = String(text || '').replace(/<!--[\s\S]*?-->/g, '');
  if (/side_?stick/i.test(xml)) return 'sidestick';
  if (/control_?stick/i.test(xml)) return 'stick';
  for (const [word] of xml.matchAll(/\w*yoke\w*/gi)) {
    if (!/handling_yoke|yoke_?hid/i.test(word)) return 'yoke';
  }
  return null;
}

async function xmlFiles(dir, depth = 0) {
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (depth < MAX_DEPTH && !SKIP_DIR.test(entry.name)) files.push(...(await xmlFiles(target, depth + 1)));
    } else if (/\.xml$/i.test(entry.name)) files.push(target);
  }
  return files;
}

/** The control named in an airframe's files, across every package holding part of it. */
async function controlFromFiles(airframeDirs) {
  const found = new Set();
  for (const dir of airframeDirs) {
    for (const file of await xmlFiles(dir)) {
      const control = controlFromText(await fsp.readFile(file, 'utf8').catch(() => ''));
      if (control) found.add(control);
    }
  }
  return ['sidestick', 'stick', 'yoke'].find((kind) => found.has(kind)) || null;
}

/** `p51d-reno-voodoo` -> `p51d-reno` -> `p51d`, until one is listed. */
function fromStockSlug(slug) {
  const words = String(slug || '').split('-');
  for (let length = words.length; length > 0; length -= 1) {
    const key = words.slice(0, length).join('-');
    if (BY_STOCK[key]) return BY_STOCK[key];
  }
  return BY_TYPE[words[0].toUpperCase()] || null;
}

/** "MD-11F" -> MD11: a model name that is itself a type designator. */
function fromModel(model) {
  const code = String(model || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return BY_TYPE[code] || BY_TYPE[code.replace(/[A-Z]+$/, '')] || null;
}

function fromDesignator(icaoType) {
  return BY_TYPE[String(icaoType || '').trim().split(/\s+/)[0].toUpperCase()] || null;
}

/** What the lists alone say about an aircraft, or null. */
function fromType(aircraft) {
  return (aircraft.sealed && fromStockSlug(aircraft.stockSlug)) || fromDesignator(aircraft.icaoType);
}

/**
 * @param {object} aircraft a finished aircraft record
 * @param {{chosen?: string, fromFiles?: string|null}} known
 * @returns {{control: string, controlSource?: 'hand'|'type'|'files'|'category'}}
 */
function controlsFor(aircraft, { chosen, fromFiles } = {}) {
  if (KINDS.includes(chosen)) return { control: chosen, controlSource: 'hand' };
  const listed = fromType(aircraft);
  if (listed) return { control: listed, controlSource: 'type' };
  if (fromFiles) return { control: fromFiles, controlSource: 'files' };
  const named = fromModel(aircraft.model);
  if (named) return { control: named, controlSource: 'type' };
  if (aircraft.category === 'Helicopter') return { control: 'cyclic', controlSource: 'category' };
  return { control: 'unknown', controlSource: undefined };
}

async function readAll(file) {
  try {
    const data = JSON.parse(await fsp.readFile(file, 'utf8'));
    return data.version === VERSION && data.entries && typeof data.entries === 'object' ? data.entries : {};
  } catch {
    return {};
  }
}

/** Every choice made by hand, as control key -> kind. */
async function readControlChoices(file) {
  return new Map(Object.entries(await readAll(file)).filter(([, kind]) => KINDS.includes(kind)));
}

/** Set one choice, or remove it with null. */
async function saveControlChoice(file, key, kind) {
  if (!key || typeof key !== 'string') throw new Error('no aircraft');
  if (kind !== null && !KINDS.includes(kind)) throw new Error('not a kind of control');
  const entries = await readAll(file);
  if (kind) entries[key] = kind;
  else delete entries[key];
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, JSON.stringify({ version: VERSION, entries }, null, 2));
}

module.exports = { controlFromText, controlFromFiles, controlsFor, fromType, readControlChoices, saveControlChoice };
