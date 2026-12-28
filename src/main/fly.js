'use strict';

// Where airlines go from an airport, and with what aircraft. Works from
// published codes and measured data; knows nothing of what is installed.

const { distanceKm } = require('./airports');

const KM_PER_NM = 1.852;
/** Fewer than this many of a type is a one-off, not what an airline flies. */
const FLEET = 3;

const nmBetween = (a, b) => Math.round(distanceKm(a, b) / KM_PER_NM);
const codesOf = (airport) => [...new Set([airport.ident, ...(airport.aliases || [])].filter(Boolean))];

/** Types an airline has in numbers and usually flies this far. */
function likelyTypes(data, fleet, nm) {
  const reach = [...fleet].filter(([type, count]) => count >= FLEET && data.types.has(type)).map(([type]) => [type, data.types.get(type)]).filter(([, usual]) => usual.max !== null && nm <= usual.max);
  const usual = reach.filter(([, { min }]) => nm >= min);
  // When all it has is meant for longer routes, it flies the short ones too:
  // Emirates has nothing smaller than a 777 to send to Muscat.
  return (usual.length ? usual : reach).map(([type]) => type);
}

/**
 * The aircraft on one airline's leg, one entry a family.
 * @returns {{family: string, kind: string, sure: 'flown'|'likely', cargo: boolean}[]}
 *   'flown' is on record; 'likely' is worked out. Empty when nothing is known.
 */
function aircraftOn(data, leg, nm) {
  const carrier = data.airlines.get(leg.airline);
  let seen = leg.flown;
  const sure = seen.length ? 'flown' : 'likely';
  // Where the records name the aircraft, nothing else flies it.
  if (!seen.length && !leg.away && carrier) seen = likelyTypes(data, carrier.fleet, nm).map((type) => ({ type, freight: carrier.freight }));
  const families = new Map();
  for (const { type, freight } of seen) {
    const known = data.types.get(type);
    if (!known) continue;
    const entry = families.get(known.family);
    if (entry) entry.cargo = entry.cargo && freight;
    else families.set(known.family, { family: known.family, kind: known.kind, sure, cargo: freight });
  }
  return [...families.values()].sort((a, b) => a.family.localeCompare(b.family, undefined, { numeric: true }));
}

/**
 * Every place airlines fly from an airport: those owned first, then the
 * busiest, then the nearest.
 * @param {(code: string) => object|null} placeOf the airport a code stands for
 */
function routesFrom({ data, airport, placeOf }) {
  const rows = new Map();
  for (const code of codesOf(airport)) {
    for (const [toCode, legs] of data.legs.get(code) || []) {
      const to = placeOf(toCode);
      if (!to || to.ident === airport.ident || rows.has(to.ident)) continue;
      const nm = nmBetween(airport, to);
      const flown = legs
        .filter((leg) => data.airlines.has(leg.airline))
        .map((leg) => ({ airline: { code: leg.airline, name: data.airlines.get(leg.airline).name }, aircraft: aircraftOn(data, leg, nm) }))
        .sort((a, b) => a.airline.name.localeCompare(b.airline.name));
      if (flown.length) rows.set(to.ident, { to, nm, legs: flown });
    }
  }
  const routes = [...rows.values()].sort((a, b) => Boolean(b.to.owned) - Boolean(a.to.owned) || b.legs.length - a.legs.length || a.nm - b.nm);
  return { airport, routes };
}

module.exports = { aircraftOn, codesOf, routesFrom };
