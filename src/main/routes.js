'use strict';

// Real airline routes, bundled by scripts/build-routes.js.
//
// Data: Virtual Radar Server standing data (CC0) for which airline flies
// where and what it owns; US DOT T-100 (public domain) for which aircraft are
// seen on routes touching the US, and how far each is flown. Keyed on
// published codes throughout.

const fs = require('node:fs');
const path = require('node:path');

const DATA = path.join(__dirname, 'data', 'routes');
let loaded = null;

const lines = (text) => text.split(/\r?\n/).filter(Boolean).map((line) => line.split('\t'));

/**
 * legs:     FROM, then `TO:AIRLINE/TYPE/TYPE*,AIRLINE TO:...`; * is freight only.
 *           AIRLINE^ has no base at either end, and is not seen in the records
 * airlines: CODE, name, F when it carries only freight, `TYPE count ...`
 * types:    TYPE, family, kind, nearest and farthest usual nm (blank when unknown)
 */
function parseRoutes({ legs, airlines, types }) {
  const data = { legs: new Map(), airlines: new Map(), types: new Map() };
  for (const [from, rest] of lines(legs)) {
    const out = new Map();
    for (const part of rest.split(' ')) {
      const [to, list] = part.split(':');
      out.set(
        to,
        list.split(',').map((entry) => {
          const [airline, ...flown] = entry.split('/');
          return { airline: airline.replace('^', ''), away: airline.endsWith('^'), flown: flown.map((type) => ({ type: type.replace('*', ''), freight: type.endsWith('*') })) };
        }),
      );
    }
    data.legs.set(from, out);
  }
  for (const [code, name, freight, fleet] of lines(airlines)) {
    const words = (fleet || '').split(' ').filter(Boolean);
    const held = new Map();
    for (let i = 0; i < words.length; i += 2) held.set(words[i], Number(words[i + 1]));
    data.airlines.set(code, { code, name, freight: freight === 'F', fleet: held });
  }
  for (const [type, family, kind, min, max] of lines(types)) {
    data.types.set(type, { family, kind, min: min ? Number(min) : null, max: max ? Number(max) : null });
  }
  return data;
}

function loadRoutes() {
  const read = (name) => fs.readFileSync(path.join(DATA, name), 'utf8');
  loaded ||= parseRoutes({ legs: read('legs.tsv'), airlines: read('airlines.tsv'), types: read('types.tsv') });
  return loaded;
}

module.exports = { parseRoutes, loadRoutes };
