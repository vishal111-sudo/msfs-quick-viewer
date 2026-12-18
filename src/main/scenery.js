'use strict';

// Scenery packages: what each one is, where it is, and what it collides with.
//
// Everything here comes from what a package declares or contains, never from
// a list of known developers or from how a folder happens to be named, so an
// add-on nobody anticipated is handled the same way as a famous one. An
// airport's place comes from its own coordinates, looked up in a database of
// the world's airports. Where a code was not read from the package itself,
// the result says so (`identSource`).

const fsp = require('node:fs/promises');
const path = require('node:path');

const airportData = require('./airports');
const { readBgl } = require('./parsers/bgl');

// Section types that mean a file puts something visible in the world.
const SECTION_SCENERY_OBJECT = 0x25;
const SECTION_MODEL_DATA = 0x2b;

// Packages that may be scenery. Authors label plenty of airports MISC, so
// those are kept if they turn out to contain one; AIRCRAFT and LIVERY never are.
const SCENERY_TYPE = 'SCENERY';
const POSSIBLE_TYPES = new Set([SCENERY_TYPE, 'MISC', 'UNKNOWN', '']);

// More airports than this with nothing visible is navigation data, not
// scenery: Navigraph's packages hold airport records for the whole world.
const NAV_DATA_AIRPORTS = 20;

/** Airports closer than this, in km, are treated as one place. */
const SAME_PLACE_KM = 3;

/**
 * How far a package's airport record may sit from the database's point for
 * the same airport, in km. Both mark "the airport" with one point, and on a
 * large field those points can be kilometres apart (JFK: 2.9), while a small
 * strip has little room to disagree.
 */
const CODE_KM = { 'Large airport': 4, 'Medium airport': 2.5 };
const CODE_KM_DEFAULT = 1.5;

/** Two candidates closer together than this cannot be told apart. */
const AMBIGUOUS_KM = 0.25;

/** A code stored in the package is believed if that airport is this close. */
const STORED_CODE_KM = 20;

/** With no airport at the spot, the country is taken from this far around. */
const COUNTRY_KM = 25;

const KIND_LABELS = {
  airport: 'Airport',
  objects: 'Landmarks and objects',
  library: 'Library',
  navdata: 'Navigation data',
  other: 'Other',
};

const STATUS_LABELS = { enabled: 'Enabled', disabled: 'Disabled', unknown: 'Not recorded' };

async function readJson(file) {
  try {
    return JSON.parse((await fsp.readFile(file, 'utf8')).replace(/^﻿/, ''));
  } catch {
    return null;
  }
}

/**
 * A package's thumbnail, found through layout.json. Developers name the folder
 * under ContentInfo as they please (`ContentInfo/tdm-leco/` inside
 * `tdm-airport-leco-a-coruna`), so assuming it matches the package missed
 * nearly two thirds of them.
 */
async function findThumbnail(dir, files) {
  const candidates = files
    .filter((file) => /^contentinfo[\\/]/i.test(file) && /^thumbnail(_small)?\.(jpe?g|png)$/i.test(path.basename(file)))
    .sort((a, b) => /_small/i.test(a) - /_small/i.test(b));
  for (const file of candidates) {
    const candidate = path.join(dir, file);
    try {
      await fsp.access(candidate);
      return candidate;
    } catch {
      // listed but missing: try the next
    }
  }
  return null;
}

function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** The fields of a database airport that describe the place. */
function placeOf(match) {
  return {
    name: match.name,
    municipality: match.municipality || undefined,
    region: match.region || undefined,
    country: match.country || undefined,
    continent: match.continent || undefined,
    closed: match.closed || undefined,
    // Every code the airport goes by, so a search for DET finds KDET.
    aliases: match.codes,
    // Two records that resolve to one real airport are the same place,
    // whatever each package calls it.
    placeKey: `${match.lat},${match.lon}`,
  };
}

/**
 * Say where an airport record is, from its coordinates. Mutates the record.
 *
 * A code stored in the package is kept as it is: it is what the sim calls the
 * airport. If the database knows that code at that spot, the place is
 * certain. If not (add-ons invent codes for strips that have none), the place
 * is whatever real airport is at those coordinates, noted as `knownAs`.
 *
 * A record with no code gets one only when exactly one real airport is at its
 * coordinates. Two candidates at similar distance, or none close enough,
 * leave it without a code: a wrong code would create false conflicts, while a
 * missing one still shows its location.
 */
function locate(airport) {
  const nearby = airportData.near(airport, SAME_PLACE_KM + 1);
  let match = null;

  if (airport.ident) {
    match =
      airportData
        .withCode(airport.ident)
        .map((candidate) => ({ ...candidate, distance: distanceKm(airport, candidate) }))
        .filter((candidate) => candidate.distance <= STORED_CODE_KM)
        .sort((x, y) => x.distance - y.distance)[0] || null;
    if (!match && nearby[0] && nearby[0].distance <= SAME_PLACE_KM) {
      [match] = nearby;
      if (match.codes.length) airport.knownAs = match.codes[0];
    }
  } else if (nearby.length) {
    // Rank by distance relative to how big each place is. 700 m from a major
    // airport's centre is inside it; 700 m from a helipad is somewhere else.
    const reachOf = (candidate) => CODE_KM[candidate.type] || CODE_KM_DEFAULT;
    const ranked = nearby
      .map((candidate) => ({ ...candidate, share: candidate.distance / reachOf(candidate) }))
      .sort((x, y) => x.share - y.share);
    const [first, second] = ranked;
    // The runner-up must be at least twice as far in those terms, and clearly
    // so: two helipads 100 m apart are both "at" the record.
    const alone = !second || (second.share >= first.share * 2 && Math.abs(second.distance - first.distance) >= AMBIGUOUS_KM);
    if (first.codes.length && first.share <= 1 && alone) {
      airport.ident = first.codes[0];
      airport.identSource = 'location';
      match = first;
    } else if (nearby[0].distance <= SAME_PLACE_KM) {
      [match] = nearby;
    }
  }

  if (match) {
    Object.assign(airport, placeOf(match));
    return;
  }
  // Nothing at the spot (a fictional island, a strip nobody has listed). The
  // country is still known if everything around agrees on it.
  const around = airportData.near(airport, COUNTRY_KM);
  const agreed = (field) => (around.length && around.every((entry) => entry[field] === around[0][field]) ? around[0][field] || undefined : undefined);
  airport.country = agreed('country');
  airport.continent = agreed('continent');
  if (airport.country) airport.region = agreed('region');
}

/** Whether two airport records are the same real place. */
function samePlace(a, b) {
  if (a.placeKey && b.placeKey) return a.placeKey === b.placeKey;
  if (a.ident && b.ident) return a.ident === b.ident && distanceKm(a, b) <= STORED_CODE_KM;
  return distanceKm(a, b) < SAME_PLACE_KM;
}

/** One entry per place: the same airport often appears in several BGLs. */
function dedupeAirports(airports) {
  const unique = [];
  // Records that carry their own code first, so a code read from the package
  // is the one kept when a second record describes the same place.
  const ordered = [...airports].sort((a, b) => (b.identSource === 'read') - (a.identSource === 'read'));
  for (const airport of ordered) {
    if (!unique.some((entry) => samePlace(entry, airport))) unique.push({ ...airport });
  }
  return unique;
}

function classify({ airports, sections }) {
  const visible = sections.has(SECTION_SCENERY_OBJECT) || sections.has(SECTION_MODEL_DATA);
  if (airports.length > NAV_DATA_AIRPORTS && !sections.has(SECTION_SCENERY_OBJECT)) return 'navdata';
  if (airports.length) return 'airport';
  if (sections.has(SECTION_SCENERY_OBJECT)) return 'objects';
  return visible ? 'library' : 'other';
}

/**
 * @param {string} dir package folder
 * @param {string} folderName
 * @param {{ source: string, label: string }} spec
 * @returns {Promise<object|null>} null when the package is not scenery
 */
async function scanSceneryPackage(dir, folderName, { source, label }) {
  const manifest = await readJson(path.join(dir, 'manifest.json'));
  if (!manifest) return null;

  const contentType = String(manifest.content_type || '').toUpperCase();
  if (!POSSIBLE_TYPES.has(contentType)) return null;

  const layout = await readJson(path.join(dir, 'layout.json'));
  const files = layout && Array.isArray(layout.content) ? layout.content.map((entry) => entry.path).filter(Boolean) : [];
  const bgls = files.filter((file) => /\.bgl$/i.test(file));

  const sections = new Set();
  const found = [];
  for (const file of bgls) {
    const bgl = await readBgl(path.join(dir, file));
    for (const type of bgl.sections) sections.add(type);
    for (const airport of bgl.airports) {
      found.push({ ...airport, file, identSource: airport.ident ? 'read' : null });
    }
    // Plainly nav data, which can run to thousands of files: stop reading.
    if (found.length > NAV_DATA_AIRPORTS * 5 && !sections.has(SECTION_SCENERY_OBJECT)) break;
  }

  // An airport labelled MISC is scenery; a MISC tool or library is not.
  if (contentType !== SCENERY_TYPE && !found.length) return null;

  // Nav data is not located: it is the whole world, and is dropped below.
  const navData = found.length > NAV_DATA_AIRPORTS && !sections.has(SECTION_SCENERY_OBJECT);
  if (!navData) for (const airport of found) locate(airport);
  const airports = dedupeAirports(found).map(({ file, ...airport }) => airport);
  const kind = classify({ airports, sections });

  const title = manifest.title || folderName;
  const creator = manifest.creator || undefined;
  const thumbnail = await findThumbnail(dir, files);

  return {
    id: `scenery:${dir}`,
    folderName,
    dir,
    title,
    developer: creator,
    version: manifest.package_version ? String(manifest.package_version) : undefined,
    kind,
    kindLabel: KIND_LABELS[kind],
    source,
    sourceLabel: label,
    thumbnail,
    // Nav data lists the whole world; those are not places this package covers.
    airports: kind === 'navdata' ? [] : airports,
    airportRecords: airports.length,
    conflicts: [],
    companions: [],
    stockAirports: [],
    stockAirportsOff: [],
  };
}

/** `fs24-asobo-airport-kjfk-new-york` -> a stock airport with its own package. */
function parseStockAirport(folderName) {
  const match = /^fs(20|24)-([a-z0-9]+)-airport-([a-z0-9]{3,5})(?:-(.+))?$/i.exec(folderName);
  if (!match) return null;
  return { ident: match[3].toUpperCase(), publisher: match[2].toLowerCase(), sim: `fs${match[1]}`, folderName };
}

const TIER_LABELS = { handcrafted: 'Handcrafted', generated: 'Generated' };

/**
 * The stock airports that have a package of their own, one per code, placed
 * from the airport database by that code. The sim builds every other airport
 * from its airport data, so these are the handcrafted ones. A code the
 * database does not know is kept but has no place on the map.
 *
 * @param {object[]} stock results of parseStockAirport, with `enabled`
 */
function stockAirportList(stock) {
  const byIdent = new Map();
  for (const entry of stock) {
    const known = byIdent.get(entry.ident);
    // FS2020 and FS2024 can both ship one; either being on means it is on.
    if (known) {
      if (entry.enabled !== 'disabled') known.enabled = entry.enabled;
      continue;
    }
    const [match] = airportData.withCode(entry.ident);
    byIdent.set(entry.ident, {
      ident: entry.ident,
      folderName: entry.folderName,
      enabled: entry.enabled,
      ...(match ? { lat: match.lat, lon: match.lon, ...placeOf(match) } : {}),
    });
  }
  return [...byIdent.values()].sort((a, b) => a.ident.localeCompare(b.ident));
}

/**
 * Say what the sim shows at each add-on airport without the add-on: its own
 * handcrafted package, or the airport it generates from data. Mutates each
 * airport's `stockTier`. An airport with no code cannot be matched, so it
 * gets none.
 */
function markStockTiers(packages, stock) {
  const handcrafted = new Set(stock.map((entry) => entry.ident));
  for (const pkg of packages) {
    for (const airport of pkg.airports) {
      const codes = [airport.ident, ...(airport.aliases || [])].filter(Boolean);
      if (!codes.length) continue;
      airport.stockTier = codes.some((code) => handcrafted.has(code)) ? 'handcrafted' : 'generated';
    }
  }
}

/**
 * Mark packages that overlap. Mutates `conflicts` and `stockAirports`.
 *
 * Only enabled packages can collide: a disabled one is not loaded. Two
 * records collide when they are the same real airport (see samePlace): two
 * different airports never match, however close.
 *
 * `conflicts` means two developers' add-ons define the same airport. That is
 * only a possible problem: a community patch for someone else's scenery looks
 * identical to a rival version of it, so the app reports it and leaves the
 * call to the person. `companions` is the same overlap from one developer,
 * often a deliberate pair (vbcorp ships a `zzz-` patch named to load last).
 * `stockAirports` means an add-on sits over a stock airport that has its own
 * package, which is normal and only worth knowing. `stockAirportsOff` are the
 * ones whose stock package is switched off in the sim.
 *
 * @param {object[]} packages results of scanSceneryPackage
 * @param {object[]} stock results of parseStockAirport
 */
function findConflicts(packages, stock) {
  const active = packages.filter((pkg) => pkg.enabled !== 'disabled' && pkg.airports.length);
  const stockByIdent = new Map(stock.map((entry) => [entry.ident, entry]));

  for (const pkg of active) {
    for (const airport of pkg.airports) {
      const stocked = [airport.ident, ...(airport.aliases || [])].find((code) => code && stockByIdent.has(code));
      if (stocked) {
        pkg.stockAirports.push(stocked);
        if (stockByIdent.get(stocked).enabled === 'disabled') pkg.stockAirportsOff.push(stocked);
      }

      const others = active.filter(
        (other) => other !== pkg && other.airports.some((candidate) => samePlace(candidate, airport)),
      );
      const entry = (list) => ({
        ident: airport.ident,
        lat: airport.lat,
        lon: airport.lon,
        with: list.map((other) => ({ id: other.id, title: other.title, folderName: other.folderName })),
      });
      const sameDeveloper = (other) => pkg.developer && other.developer === pkg.developer;
      const rivals = others.filter((other) => !sameDeveloper(other));
      const companions = others.filter(sameDeveloper);
      if (rivals.length) pkg.conflicts.push(entry(rivals));
      if (companions.length) pkg.companions.push(entry(companions));
    }
  }
}

/**
 * Merge spellings of one developer, so "inibuilds" and "iniBuilds" are not two
 * sidebar entries. The most common spelling wins, then the one with the most
 * capitals. Mutates `developer`, and runs before conflicts are found so the
 * same-developer check sees one name.
 */
function unifyDevelopers(packages) {
  const spellings = new Map();
  for (const pkg of packages) {
    if (!pkg.developer) continue;
    const key = pkg.developer.trim().toLowerCase();
    if (!spellings.has(key)) spellings.set(key, new Map());
    const counts = spellings.get(key);
    counts.set(pkg.developer, (counts.get(pkg.developer) || 0) + 1);
  }
  const capitals = (value) => value.replace(/[^A-Z]/g, '').length;
  for (const pkg of packages) {
    if (!pkg.developer) continue;
    const counts = spellings.get(pkg.developer.trim().toLowerCase());
    [pkg.developer] = [...counts.entries()].sort((a, b) => b[1] - a[1] || capitals(b[0]) - capitals(a[0]))[0];
  }
}

/** The text search runs against, built once the package is complete. */
function finishPackage(pkg) {
  const unique = (field) => [...new Set(pkg.airports.map((airport) => airport[field]).filter(Boolean))];
  const places = [
    ...['ident', 'name', 'municipality', 'region', 'country', 'continent'].flatMap(unique),
    ...new Set(pkg.airports.flatMap((airport) => airport.aliases || [])),
  ];
  return {
    ...pkg,
    countries: unique('country'),
    continents: unique('continent'),
    stockTiers: unique('stockTier').map((tier) => TIER_LABELS[tier]),
    name: pkg.title,
    // Three states, not two. Content.xml only lists what the sim has recorded,
    // so a package added since then is unknown rather than enabled.
    status: STATUS_LABELS[pkg.enabled] || STATUS_LABELS.unknown,
    searchText: [pkg.title, pkg.developer, pkg.folderName, pkg.kindLabel, ...places].filter(Boolean).join(' ').toLowerCase(),
  };
}

module.exports = {
  scanSceneryPackage,
  parseStockAirport,
  findConflicts,
  markStockTiers,
  stockAirportList,
  unifyDevelopers,
  finishPackage,
  locate,
  samePlace,
  distanceKm,
  KIND_LABELS,
};
