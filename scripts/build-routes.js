'use strict';

// Rebuilds src/main/data/routes/ from the files scripts/fetch-routes.js gets.
//
//   node scripts/fetch-routes.js <folder>
//   node scripts/build-routes.js <folder>
//
// Virtual Radar Server standing data (CC0) says which airline flies where and
// what it owns. US DOT T-100 (public domain) says which types flew each route
// touching the US, and how far each type is flown. Everything is keyed on
// published codes.

const fs = require('node:fs');
const path = require('node:path');

const { BY_TYPE } = require('../src/main/data/families');
const { withCode } = require('../src/main/airports');

const source = process.argv[2];
if (!source) {
  console.error('usage: node scripts/build-routes.js <folder from fetch-routes.js>');
  process.exit(1);
}
const OUT = path.join(__dirname, '..', 'src', 'main', 'data', 'routes');

/** BTS aircraft type codes to ICAO designators. Two published lists; BTS does not split some. */
const T100_TYPES = {
  '035': 'C206', '036': 'C172', '040': 'DHC2', '042': 'DHC3', '079': 'PA32', 125: 'C402', 131: 'BN2P', 194: 'PA31',
  339: 'A339', 359: 'A359', 405: 'B190', 406: 'BE20', 415: 'C208', 416: 'C208', 421: 'C408', 441: 'AT43 AT45 AT46', 442: 'AT72 AT75 AT76',
  458: 'BE30 B350', 459: 'SF34', 479: 'PC12', 482: 'DH8D', 483: 'DH8A', 485: 'DHC6', 530: 'CRJ7', 608: 'B712', 612: 'B737', 614: 'B738',
  617: 'B734', 619: 'B733', 622: 'B752', 623: 'B753', 624: 'B764', 625: 'B762', 626: 'B763', 627: 'B772 B77L', 629: 'CRJ2', 631: 'CRJ7',
  634: 'B739', 637: 'B77W', 638: 'CRJ9', 655: 'MD82 MD83 MD88', 673: 'E75L E75S', 674: 'E135', 675: 'E145', 676: 'E135', 677: 'E170',
  678: 'E190', 683: 'B77L', 687: 'A333', 691: 'A306', 694: 'A320', 696: 'A332', 698: 'A319', 699: 'A321', 721: 'A21N', 722: 'A20N',
  723: 'BCS1', 724: 'BCS3', 740: 'MD11', 748: 'E295', 819: 'B744', 820: 'B744', 821: 'B748', 824: 'A339', 836: 'A35K', 837: 'B78X',
  838: 'B38M', 839: 'B39M', 871: 'A343', 874: 'A346', 882: 'A388', 887: 'B788', 888: 'B739', 889: 'B789', 894: 'B38M',
};
/** Scheduled flights, passenger and all-cargo. Charters are not routes. */
const SCHEDULED = new Set(['F', 'G']);
const SEEN = 20; // departures before a type, or a listed airline, counts as flying a route
const REGULAR = 100; // departures before a route missing from the standing data is added
const MEASURED = 200; // departures before a type's usual distances mean anything
const FREIGHT = '2';
const STATUTE_PER_NM = 1.15078;
/** Names for airline types that no family in the library covers. */
const NAMES = {
  AJ27: 'Comac C909', B190: 'Beechcraft 1900', BN2P: 'Britten-Norman Islander', C206: 'Cessna 206', C402: 'Cessna 402', C408: 'Cessna SkyCourier',
  C919: 'Comac C919', DHC2: 'De Havilland Canada Beaver', DHC3: 'De Havilland Canada Otter', DHC6: 'De Havilland Canada Twin Otter',
  PA31: 'Piper PA-31 Navajo', PC12: 'Pilatus PC-12', SF34: 'Saab 340', SU95: 'Sukhoi Superjet',
};
const familyOf = (type) => BY_TYPE[type] || NAMES[type];
/** Jets the size class alone would misplace. */
const REGIONAL = new Set(['BAe 146 / Avro RJ', 'Bombardier CRJ', 'Embraer ERJ', 'Embraer E-Jet', 'Fokker 70 / 100', 'Comac C909', 'Sukhoi Superjet']);
const ONE_AISLE = new Set(['Boeing 707', 'Boeing 757', 'McDonnell Douglas DC-8']);
/** BTS counts the A321XLR, a neo, with the older A321, which cannot fly this far. */
const A321_REACH = 2700; // nm
/** An airline with this many destinations from an airport has a base there. */
const BASE = 6;

function* csvRows(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  let header = null;
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const cells = line.includes('"') ? [...line.matchAll(/("((?:[^"]|"")*)"|[^,]*)(,|$)/g)].map((m) => (m[2] === undefined ? m[1] : m[2].replace(/""/g, '"'))) : line.split(',');
    if (!header) header = cells;
    else yield Object.fromEntries(header.map((name, i) => [name, cells[i] || '']));
  }
}

function filesIn(folder) {
  return fs.readdirSync(folder, { recursive: true }).filter((name) => name.endsWith('.csv')).map((name) => path.join(folder, name));
}

const standing = (name) => path.join(source, 'standing-data', name, 'schema-01');
const plain = (text) => String(text || '').normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');
const nested = (map, key, make) => map.get(key) || map.set(key, make()).get(key);

/* ---------- standing data ---------- */

const icaoOf = new Map();
for (const file of filesIn(standing('airports'))) {
  for (const { ICAO, IATA } of csvRows(file)) if (/^[A-Z]{3}$/.test(IATA) && /^[A-Z0-9]{4}$/.test(ICAO) && !icaoOf.has(IATA)) icaoOf.set(IATA, ICAO);
}

const airlines = new Map();
for (const file of filesIn(standing('airlines'))) {
  for (const { ICAO, IATA, Name } of csvRows(file)) if (/^[A-Z]{3}$/.test(ICAO)) airlines.set(ICAO, { name: Name.trim(), iata: IATA, fleet: new Map(), legs: 0 });
}

for (const file of filesIn(standing('aircraft'))) {
  for (const { ModelICAO, AirlineCode } of csvRows(file)) {
    const airline = airlines.get(AirlineCode);
    if (airline && ModelICAO) airline.fleet.set(ModelICAO, (airline.fleet.get(ModelICAO) || 0) + 1);
  }
}

// FROM, TO, airline, then { types: Map(type -> [passenger, freight]), listed }
const legs = new Map();
const legOf = (from, to, airline) => nested(nested(nested(legs, from, () => new Map()), to, () => new Map()), airline, () => ({ types: new Map(), listed: false, departures: 0 }));
const known = (code) => withCode(code).some((a) => !a.closed);
for (const file of filesIn(standing('routes'))) {
  for (const { AirlineCode, AirportCodes } of csvRows(file)) {
    if (!airlines.has(AirlineCode)) continue;
    const stops = AirportCodes.split('-');
    for (let i = 1; i < stops.length; i += 1) if (stops[i] !== stops[i - 1]) legOf(stops[i - 1], stops[i], AirlineCode).listed = true;
  }
}
for (const [, out] of legs) for (const [, by] of out) for (const code of by.keys()) airlines.get(code).legs += 1;

/* ---------- T-100 ---------- */

const NOISE = /\b(inc|llc|ltd|lp|co|corp|corporation|company|limited|the|gmbh|sa|plc)\b\.?|d\/b\/?a.*$|dba .*$/gi;
const named = new Map();
for (const [code, { name }] of airlines) named.set(plain(name.replace(NOISE, '')), code);

/** BTS carrier to ICAO: by name, else by its IATA or ICAO code, the busiest when several share it. */
const carriers = new Map();
function carrierOf(code, name) {
  if (!carriers.has(code)) {
    const sharing = [...airlines].filter(([icao, a]) => a.iata === code || icao === code).sort((a, b) => b[1].legs - a[1].legs);
    const byName = named.get(plain(name.replace(NOISE, '')));
    let icao = byName && (sharing.length === 0 || sharing.some(([one]) => one === byName)) ? byName : sharing[0] && sharing[0][0];
    if (!icao) {
      // Missing from the standing data. BTS has its name and its flights.
      icao = `~${code}`;
      const trading = name.split(/\bd\/?b\/?a\b/i).pop().replace(/,?\s*\b(inc|llc|ltd|limited)\b\.?/gi, '').trim();
      airlines.set(icao, { name: trading, iata: code, fleet: new Map(), legs: 0 });
    }
    carriers.set(code, icao);
  }
  return carriers.get(code);
}

const distances = new Map(); // type -> Map(nm -> departures)
const carrying = new Map(); // the same, passenger flights only
const reporting = new Map(); // airline -> [passenger, freight] departures
for (const file of fs.readdirSync(source).filter((name) => /^t100-\d{4}\.csv$/.test(name))) {
  for (const row of csvRows(path.join(source, file))) {
    const flown = Number(row.DEPARTURES_PERFORMED);
    if (!flown || !SCHEDULED.has(row.CLASS) || row.ORIGIN === row.DEST) continue;
    const freight = row.AIRCRAFT_CONFIG === FREIGHT ? 1 : 0;
    const nm = Math.round(Number(row.DISTANCE) / STATUTE_PER_NM);
    const listed = (T100_TYPES[row.AIRCRAFT_TYPE] || '').split(' ').filter(Boolean);
    const types = listed.map((type) => (type === 'A321' && nm > A321_REACH ? 'A21N' : type));
    for (const type of types) {
      const seen = nested(distances, type, () => new Map());
      seen.set(nm, (seen.get(nm) || 0) + flown);
      if (!freight) {
        const passengers = nested(carrying, type, () => new Map());
        passengers.set(nm, (passengers.get(nm) || 0) + flown);
      }
    }
    const airline = carrierOf(row.UNIQUE_CARRIER, row.UNIQUE_CARRIER_NAME);
    nested(reporting, airline, () => [0, 0])[freight] += flown;
    const from = icaoOf.get(row.ORIGIN);
    const to = icaoOf.get(row.DEST);
    if (!from || !to) continue;
    const leg = legOf(from, to, airline);
    leg.departures += flown;
    for (const type of types) nested(leg.types, type, () => [0, 0])[freight] += flown;
  }
}

/* ---------- write ---------- */

const countries = new Map();
const countryOf = (code) => {
  if (!countries.has(code)) countries.set(code, (withCode(code)[0] || { country: '' }).country);
  return countries.get(code);
};
const isUS = (code) => countryOf(code) === 'United States';

// How many places each airline flies from each airport. A leg with a base at
// neither end is the tail of a longer flight, by whatever plane came that far.
const reach = new Map(); // airline -> Map(airport -> destinations)
for (const [from, out] of legs) {
  for (const by of out.values()) {
    for (const airline of by.keys()) {
      const served = nested(reach, airline, () => new Map());
      served.set(from, (served.get(from) || 0) + 1);
    }
  }
}
const isAway = (airline, from, to) => {
  const by = reach.get(airline);
  const base = Math.min(BASE, Math.max(...by.values()));
  return (by.get(from) || 0) < base && (by.get(to) || 0) < base;
};

let count = 0;
let stale = 0;
let aways = 0;
const usedAirlines = new Set();
const usedTypes = new Set([...Object.keys(BY_TYPE), ...Object.keys(NAMES)]);
const legLines = [];
for (const from of [...legs.keys()].filter(known).sort()) {
  const parts = [];
  for (const to of [...legs.get(from).keys()].filter(known).sort()) {
    const entries = [];
    for (const [airline, leg] of [...legs.get(from).get(to)].sort(([a], [b]) => (a < b ? -1 : 1))) {
      // Every airline must report flights touching the US, so there a route
      // nobody reports is no longer flown. Elsewhere, an airline with no
      // aircraft on any register has gone.
      const gone = isUS(from) || isUS(to) ? leg.departures < SEEN : !leg.departures && !airlines.get(airline).fleet.size;
      if (gone) {
        stale += 1;
        continue;
      }
      if (!leg.listed && leg.departures < REGULAR) continue;
      const flown = [];
      for (const [type, [passenger, freight]] of leg.types) {
        if (passenger >= SEEN) flown.push(type);
        if (freight >= SEEN) flown.push(`${type}*`);
      }
      flown.forEach((type) => usedTypes.add(type.replace('*', '')));
      const away = !flown.length && isAway(airline, from, to);
      entries.push([away ? `${airline}^` : airline, ...flown.sort()].join('/'));
      if (away) aways += 1;
      usedAirlines.add(airline);
      count += 1;
    }
    if (entries.length) parts.push(`${to}:${entries.join(',')}`);
  }
  if (parts.length) legLines.push(`${from}\t${parts.join(' ')}`);
}

const FREIGHT_NAME = /\b(cargo|freight|logistics|dhl|parcel|courier|express cargo)\b|cargolux|aircargo/i;
const airlineLines = [...usedAirlines].sort().map((code) => {
  const { name, fleet } = airlines.get(code);
  const [passenger, freight] = reporting.get(code) || [0, 0];
  const onlyFreight = passenger + freight > 0 ? freight > 20 * passenger : FREIGHT_NAME.test(name);
  const held = [...fleet].filter(([type]) => usedTypes.has(type)).sort((a, b) => b[1] - a[1]);
  return [code, name, onlyFreight ? 'F' : '', held.map(([type, n]) => `${type} ${n}`).join(' ')].join('\t');
});

/** The nm below which `share` of a type's departures fall. */
function percentile(seen, share) {
  const total = [...seen.values()].reduce((sum, n) => sum + n, 0);
  let sofar = 0;
  for (const [nm, n] of [...seen].sort((a, b) => a[0] - b[0])) {
    sofar += n;
    if (sofar >= share * total) return nm;
  }
  return 0;
}

// Kinds from the published engine type and wake class.
const kinds = new Map();
for (const file of filesIn(standing('model-type'))) {
  for (const row of csvRows(file)) {
    const family = familyOf(row.ICAO);
    if (!family || kinds.has(row.ICAO)) continue;
    let kind = { T: 'turboprop', P: 'piston' }[row.EngineTypeCode] || 'narrow';
    if (kind === 'narrow' && REGIONAL.has(family)) kind = 'regional';
    else if (kind === 'narrow' && 'HJ'.includes(row.WakeTurbulenceCode) && !ONE_AISLE.has(family)) kind = 'wide';
    kinds.set(row.ICAO, kind);
  }
}

// A type rarely seen in the US takes its family's distances. The nearest is
// that of its kind when that is shorter: long-range types cross oceans in the
// US records, but fly shorter routes elsewhere. Passenger flights only: freighters
// hop between hubs in a way passenger aircraft do not.
const pooled = (matches, from = distances) => {
  const all = new Map();
  for (const [type, seen] of from) if (matches(type)) for (const [nm, n] of seen) all.set(nm, (all.get(nm) || 0) + n);
  return [...all.values()].reduce((sum, n) => sum + n, 0) >= MEASURED ? all : null;
};
const nearest = {};
for (const kind of new Set(kinds.values())) {
  const seen = pooled((type) => kinds.get(type) === kind, carrying);
  nearest[kind] = seen ? percentile(seen, 0.02) : Infinity;
}
const typeLines = [...usedTypes].filter((type) => kinds.has(type)).sort().map((type) => {
  const kind = kinds.get(type);
  const seen = pooled((other) => other === type) || pooled((other) => familyOf(other) === familyOf(type));
  return [type, familyOf(type), kind, seen ? Math.min(percentile(seen, 0.02), nearest[kind]) : '', seen ? percentile(seen, 0.98) : ''].join('\t');
});
console.log('nearest usual nm by kind', nearest);

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'legs.tsv'), `${legLines.join('\n')}\n`);
fs.writeFileSync(path.join(OUT, 'airlines.tsv'), `${airlineLines.join('\n')}\n`);
fs.writeFileSync(path.join(OUT, 'types.tsv'), `${typeLines.join('\n')}\n`);
console.log(`${count} legs (${stale} no longer flown left out, ${aways} with no base at either end), ${airlineLines.length} airlines, ${typeLines.length} types`);
