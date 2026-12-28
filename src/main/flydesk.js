'use strict';

// Fly, for the library as last scanned: which airports are yours, and the
// routes from any airport.

const { withCode } = require('./airports');
const { codesOf, routesFrom } = require('./fly');

const real = (code) => withCode(code).find((airport) => !airport.closed) || null;

/** What a page needs to say about an airport, and no more. */
function placeOf(airport, owned, packageId) {
  return {
    ident: airport.ident,
    aliases: airport.aliases || [airport.ident],
    name: airport.name || airport.ident,
    municipality: airport.municipality || '',
    country: airport.country || '',
    lat: airport.lat,
    lon: airport.lon,
    owned,
    packageId,
  };
}

const usable = (airport) => Boolean(airport.ident) && Number.isFinite(airport.lat) && Number.isFinite(airport.lon);

/** Add-on airports, then the sim's handcrafted ones, unless switched off. */
function ownedAirports(scenery) {
  const found = new Map();
  const add = (airport, owned, packageId) => {
    if (usable(airport) && !found.has(airport.ident)) found.set(airport.ident, placeOf(airport, owned, packageId));
  };
  for (const pkg of scenery.packages) {
    if (pkg.enabled !== 'disabled') pkg.airports.forEach((airport) => add(airport, 'addon', pkg.id));
  }
  for (const airport of scenery.stockAirports || []) {
    if (airport.enabled !== 'disabled') add(airport, 'handcrafted', null);
  }
  return [...found.values()];
}

class FlyDesk {
  constructor(data) {
    this.data = data;
    this.scan = null;
    this.owned = [];
    this.byCode = new Map();
  }

  /** Call before asking: does nothing when the scan is the same one. */
  open(scan) {
    if (!scan || this.scan === scan) return;
    this.scan = scan;
    this.owned = ownedAirports(scan.scenery);
    this.byCode = new Map();
    for (const airport of this.owned) for (const code of codesOf(airport)) if (!this.byCode.has(code)) this.byCode.set(code, airport);
  }

  find(code) {
    const airport = real(code);
    return this.byCode.get(code) || (airport && placeOf({ ...airport, ident: code, aliases: airport.codes }, null, null));
  }

  served(airport) {
    return codesOf(airport).some((code) => this.data.legs.has(code));
  }

  /** The owned airports that airlines fly from. */
  airports() {
    return this.owned.filter((airport) => this.served(airport));
  }

  /** @returns {{airport: object, routes: object[]}|null} */
  routes(ident) {
    const airport = this.find(ident);
    return airport ? routesFrom({ data: this.data, airport, placeOf: (code) => this.find(code) }) : null;
  }

  /** Which airports in a scenery package have routes to show. */
  routed(packageId) {
    const pkg = this.scan && this.scan.scenery.packages.find((p) => p.id === packageId);
    return pkg ? pkg.airports.filter((a) => usable(a) && this.served(a)).map((a) => a.ident) : [];
  }
}

module.exports = { FlyDesk, ownedAirports };
