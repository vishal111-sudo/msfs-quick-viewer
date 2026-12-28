'use strict';

// Which family card an aircraft belongs on (data/families.js holds the lists).
//
// In order: its ICAO type designator; its stock package slug; a model name
// that begins with a designator; a name that begins with a listed family's;
// its own name without the brackets. When none
// of those says two aircraft are related, they stay apart.

const { BY_TYPE, BY_STOCK } = require('./data/families');

const FAMILIES = [...new Set(Object.values(BY_TYPE))];

/** `p51d-reno-voodoo` -> `p51d-reno` -> `p51d`, until one is listed. */
function fromStockSlug(slug) {
  const words = String(slug || '').split('-');
  for (let length = words.length; length > 0; length -= 1) {
    const family = BY_STOCK[words.slice(0, length).join('-')];
    if (family) return family;
  }
  return null;
}

/** "MD-11F" -> MD11, "PA24-250" -> PA24: a model name that is or begins with a type designator. */
function fromModel(model) {
  const words = String(model || '').toUpperCase().split(/[^A-Z0-9]+/);
  const code = words.join('');
  return BY_TYPE[code] || BY_TYPE[code.replace(/[A-Z]+$/, '')] || (words[0].length > 2 && BY_TYPE[words[0]]) || null;
}

/** "Airbus A300-600 Freighter" -> Airbus A300: the name begins with a family's. */
function fromName(name) {
  const text = String(name || '').toLowerCase();
  return FAMILIES.find((family) => text.startsWith(family.toLowerCase()) && !/[a-z0-9]/.test(text.charAt(family.length))) || null;
}

const withoutBrackets = (name) => String(name || '').replace(/\s*\([^()]*\)\s*$/, '').trim();

/**
 * @param {object} aircraft a finished aircraft record
 * @returns {{familyKey: string, familyName: string}}
 */
function familyFor(aircraft) {
  const type = String(aircraft.icaoType || '').trim().split(/\s+/)[0].toUpperCase();
  const listed = BY_TYPE[type] || (aircraft.sealed && fromStockSlug(aircraft.stockSlug)) || (!type && (fromModel(aircraft.model) || fromName(aircraft.name)));
  if (listed) return { familyKey: listed, familyName: listed };

  const own = withoutBrackets(aircraft.name) || String(aircraft.name || aircraft.id);
  return { familyKey: type ? `type:${type}` : `name:${own.toLowerCase()}`, familyName: own };
}

module.exports = { familyFor };
