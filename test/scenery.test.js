'use strict';

// Scenery: reading airports out of BGL files, classifying packages, and
// finding overlaps. The BGLs are built here byte by byte, because real ones
// are developers' copyrighted files. Each case mirrors a real package.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { readBgl, decodeIdent } = require('../src/main/parsers/bgl');
const {
  scanSceneryPackage,
  parseStockAirport,
  findConflicts,
  markStockTiers,
  stockAirportList,
  finishPackage,
  unifyDevelopers,
  locate,
} = require('../src/main/scenery');
const airportData = require('../src/main/airports');

const load = (file) =>
  import(require('node:url').pathToFileURL(path.join(__dirname, '..', 'ui', 'lib', file)));

const MAGIC = 0x19920201;
const HEADER = 0x38;
const SPEC = { source: 'Community', label: 'Community' };

function encodeIdent(ident) {
  let value = 0;
  for (const char of ident) {
    const code = char >= 'A' ? char.charCodeAt(0) - 65 + 12 : char.charCodeAt(0) - 48 + 2;
    value = value * 38 + code;
  }
  return value * 32;
}

/** A BGL holding the given airports, plus any extra (empty) section types. */
function buildBgl(airports, { extraSections = [], recordType = 0x56 } = {}) {
  const sectionCount = (airports.length ? 1 : 0) + extraSections.length;
  const records = Buffer.alloc(airports.length * 0x30);
  airports.forEach((airport, index) => {
    const at = index * 0x30;
    records.writeUInt16LE(recordType, at);
    records.writeUInt32LE(0x30, at + 2);
    records.writeUInt32LE(Math.round(((airport.lon + 180) * 3 * 0x10000000) / 360), at + 0x0c);
    records.writeUInt32LE(Math.round(((90 - airport.lat) * 2 * 0x10000000) / 180), at + 0x10);
    if (airport.ident && recordType === 0x56) records.writeUInt32LE(encodeIdent(airport.ident), at + 0x28);
  });

  const header = Buffer.alloc(HEADER);
  header.writeUInt32LE(MAGIC, 0);
  header.writeUInt32LE(HEADER, 4);
  header.writeUInt32LE(sectionCount, 0x14);

  const table = Buffer.alloc(sectionCount * 20);
  const subsectionAt = HEADER + table.length;
  const recordsAt = subsectionAt + 16;
  let row = 0;
  if (airports.length) {
    table.writeUInt32LE(0x03, 0);
    table.writeUInt32LE(0, 4);
    table.writeUInt32LE(1, 8);
    table.writeUInt32LE(subsectionAt, 12);
    row = 1;
  }
  for (const type of extraSections) {
    table.writeUInt32LE(type, row * 20);
    row += 1;
  }

  const subsection = Buffer.alloc(16);
  subsection.writeUInt32LE(airports.length, 4);
  subsection.writeUInt32LE(recordsAt, 8);
  subsection.writeUInt32LE(records.length, 12);
  return Buffer.concat([header, table, subsection, records]);
}

function tempRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'msfsqv-scenery-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

/** A package folder. `bgls` maps relative path to file contents. */
function makePackage(root, folderName, { manifest = {}, bgls = {} } = {}) {
  const dir = path.join(root, folderName);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'manifest.json'),
    JSON.stringify({ content_type: 'SCENERY', title: folderName, creator: 'Studio', ...manifest }),
  );
  fs.writeFileSync(path.join(dir, 'layout.json'), JSON.stringify({ content: Object.keys(bgls).map((p) => ({ path: p })) }));
  for (const [file, contents] of Object.entries(bgls)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), contents);
  }
  return dir;
}

const scan = (root, folderName) => scanSceneryPackage(path.join(root, folderName), folderName, SPEC);

test('idents decode from the base-38 form', () => {
  assert.equal(decodeIdent(encodeIdent('KPWM')), 'KPWM');
  assert.equal(decodeIdent(encodeIdent('1C5')), '1C5');
  assert.equal(decodeIdent(0), null);
});

test('reads ident and location from a classic airport record', async (t) => {
  const root = tempRoot(t);
  const file = path.join(root, 'a.bgl');
  fs.writeFileSync(file, buildBgl([{ ident: 'LPMA', lat: 32.6942, lon: -16.7781 }]));
  const { valid, airports, sections } = await readBgl(file);
  assert.equal(valid, true);
  assert.deepEqual(sections, [3]);
  assert.equal(airports[0].ident, 'LPMA');
  assert.ok(Math.abs(airports[0].lat - 32.6942) < 0.001);
  assert.ok(Math.abs(airports[0].lon + 16.7781) < 0.001);
});

test('the newer record type gives a location and no ident', async (t) => {
  const root = tempRoot(t);
  const file = path.join(root, 'a.bgl');
  fs.writeFileSync(file, buildBgl([{ lat: 51.472, lon: -0.455 }], { recordType: 0x113 }));
  const { airports } = await readBgl(file);
  assert.equal(airports[0].ident, null);
  assert.ok(Math.abs(airports[0].lat - 51.472) < 0.001);
});

test('malformed files are ignored, never fatal', async (t) => {
  const root = tempRoot(t);
  const cases = {
    'empty.bgl': Buffer.alloc(0),
    'notbgl.bgl': Buffer.from('this is not a bgl file at all, just some text padding it out past the header'),
    'truncated.bgl': buildBgl([{ ident: 'KJFK', lat: 40, lon: -73 }]).subarray(0, 70),
  };
  for (const [name, contents] of Object.entries(cases)) {
    const file = path.join(root, name);
    fs.writeFileSync(file, contents);
    assert.deepEqual((await readBgl(file)).airports, [], name);
  }
  assert.deepEqual((await readBgl(path.join(root, 'missing.bgl'))).airports, []);

  // A section claiming far more data than exists must stop, not loop.
  const hostile = buildBgl([{ ident: 'KJFK', lat: 40, lon: -73 }]);
  hostile.writeUInt32LE(0xffffffff, 0x14);
  const file = path.join(root, 'hostile.bgl');
  fs.writeFileSync(file, hostile);
  await readBgl(file);
});

// These run against the bundled airport database, with real coordinates.

test('an airport with no stored code gets one from where it is', async (t) => {
  const root = tempRoot(t);
  makePackage(root, 'some-pack', {
    bgls: { 'scenery/a.bgl': buildBgl([{ lat: 42.409, lon: -83.009 }], { recordType: 0x113, extraSections: [0x25] }) },
  });
  const pkg = await scan(root, 'some-pack');
  const [airport] = pkg.airports;
  assert.equal(airport.ident, 'KDET');
  assert.equal(airport.identSource, 'location');
  assert.equal(airport.municipality, 'Detroit');
  assert.equal(airport.country, 'United States');
});

test('a folder name is never read for a code', async (t) => {
  // Named for JFK, built at Detroit. The files are right; the name is not.
  const root = tempRoot(t);
  makePackage(root, 'studio-airport-kjfk-new-york', {
    bgls: { 'scenery/kjfk.bgl': buildBgl([{ lat: 42.409, lon: -83.009 }], { recordType: 0x113 }) },
  });
  const pkg = await scan(root, 'studio-airport-kjfk-new-york');
  assert.deepEqual(pkg.airports.map((airport) => airport.ident), ['KDET']);
});

test('a stored code is kept, marked read, and gains its place', async (t) => {
  const root = tempRoot(t);
  makePackage(root, 'bolingbrook-airport', {
    bgls: { 'scenery/ClowScenery.bgl': buildBgl([{ ident: '1C5', lat: 41.696, lon: -88.129 }], { extraSections: [0x25] }) },
  });
  const pkg = await scan(root, 'bolingbrook-airport');
  assert.equal(pkg.airports[0].ident, '1C5');
  assert.equal(pkg.airports[0].identSource, 'read');
  assert.equal(pkg.airports[0].region, 'Illinois');
  assert.equal(pkg.airports[0].knownAs, undefined);
});

test('a code the add-on made up is kept, with the real airport noted beside it', () => {
  // Pittsburg Landing, Oregon, shipped under the code PIT.
  const airport = { ident: 'PIT', identSource: 'read', lat: 45.62997, lon: -116.47498 };
  locate(airport);
  assert.equal(airport.ident, 'PIT');
  assert.equal(airport.knownAs, 'O29');
  assert.match(airport.name, /Pittsburg Landing/);
});

test('the code shown follows the published convention, not one database column', () => {
  const lettered = { lat: 42.409, lon: -83.009 }; // FAA "DET": letters only, so K is added
  locate(lettered);
  assert.equal(lettered.ident, 'KDET');
  const numbered = { lat: 44.9116, lon: -115.4857 }; // FAA "3U2": has a digit, so never K3U2
  locate(numbered);
  assert.equal(numbered.ident, '3U2');
});

test('nothing at the spot means no code and no invented place', () => {
  const airport = { lat: 9, lon: -87.5 }; // open Pacific
  locate(airport);
  assert.equal(airport.ident, undefined);
  assert.equal(airport.name, undefined);
  assert.equal(airport.country, undefined);
});

const PLACES = { countries: { XX: ['Testland', 'Europe'] }, regions: { 'XX-1': 'North' } };
const row = (codes, name, lat, lon, type) => [codes, name, lat, lon, 'XX', 'XX-1', 'Town', type].join('\t');

test('two real airports at a similar distance leave the code open', (t) => {
  t.after(() => airportData.useIndex(null));
  airportData.useIndex({ airports: [row('AAAA', 'First', 10, 10, 'S'), row('BBBB', 'Second', 10.008, 10, 'S')].join('\n'), places: PLACES });
  const between = { lat: 10.0035, lon: 10 };
  locate(between);
  assert.equal(between.ident, undefined, 'a wrong code is worse than none');
  assert.equal(between.country, 'Testland', 'the country is not in doubt');

  const onFirst = { lat: 10.0002, lon: 10 };
  locate(onFirst);
  assert.equal(onFirst.ident, 'AAAA');
});

test('a large airport is matched from further out than a small strip', (t) => {
  t.after(() => airportData.useIndex(null));
  const offset = 2.9 / 111; // degrees of latitude in 2.9 km, as JFK measures
  airportData.useIndex({ airports: row('BIGG', 'Big', 10, 10, 'L'), places: PLACES });
  const big = { lat: 10 + offset, lon: 10 };
  locate(big);
  assert.equal(big.ident, 'BIGG');

  airportData.useIndex({ airports: row('TINY', 'Tiny', 10, 10, 'S'), places: PLACES });
  const small = { lat: 10 + offset, lon: 10 };
  locate(small);
  assert.equal(small.ident, undefined);
  assert.equal(small.name, 'Tiny', 'still named as the nearest place');
});

test('an airport the database lists without a code is named, not coded', (t) => {
  t.after(() => airportData.useIndex(null));
  airportData.useIndex({ airports: row('', 'Bush Strip', 10, 10, 'S'), places: PLACES });
  const airport = { lat: 10, lon: 10 };
  locate(airport);
  assert.equal(airport.ident, undefined);
  assert.equal(airport.name, 'Bush Strip');
  assert.equal(airport.identSource, undefined, 'nothing was adopted, so nothing is marked as adopted');
});

test('the same airport in several files counts once', async (t) => {
  const root = tempRoot(t);
  const place = { ident: 'EDDF', lat: 50.033, lon: 8.57 };
  makePackage(root, 'aerosoft-airport-eddf-frankfurt', {
    bgls: { 'a.bgl': buildBgl([place]), 'b.bgl': buildBgl([place]), 'c.bgl': buildBgl([{ lat: 50.034, lon: 8.571 }], { recordType: 0x113 }) },
  });
  const pkg = await scan(root, 'aerosoft-airport-eddf-frankfurt');
  assert.equal(pkg.airports.length, 1);
});

test('packages are classified from what they contain, not who made them', async (t) => {
  const root = tempRoot(t);
  const world = Array.from({ length: 40 }, (_, i) => ({ ident: `K${String(i).padStart(3, '0')}`, lat: i, lon: i }));
  makePackage(root, 'some-nav-data', { bgls: { 'nav.bgl': buildBgl(world, { extraSections: [0x13] }) } });
  makePackage(root, 'bush-strips-pack', {
    bgls: { 'a.bgl': buildBgl(world, { extraSections: [0x25] }) },
  });
  makePackage(root, 'some-city-pack', { bgls: { 'a.bgl': buildBgl([], { extraSections: [0x25, 0x2b] }) } });
  makePackage(root, 'some-common-library', { bgls: { 'a.bgl': buildBgl([], { extraSections: [0x2b, 0x30] }) } });
  makePackage(root, 'tool-with-no-bgl', {});

  const nav = await scan(root, 'some-nav-data');
  assert.equal(nav.kind, 'navdata');
  assert.deepEqual(nav.airports, [], 'nav data must not claim airports worldwide');
  assert.equal((await scan(root, 'bush-strips-pack')).kind, 'airport');
  assert.equal((await scan(root, 'some-city-pack')).kind, 'objects');
  assert.equal((await scan(root, 'some-common-library')).kind, 'library');
  assert.equal((await scan(root, 'tool-with-no-bgl')).kind, 'other');
});

test('the thumbnail is found wherever the package keeps it', async (t) => {
  const root = tempRoot(t);
  const dir = makePackage(root, 'tdm-airport-leco-a-coruna', { bgls: { 'a.bgl': buildBgl([{ ident: 'LECO', lat: 43.3, lon: -8.4 }]) } });
  const image = path.join('ContentInfo', 'tdm-leco', 'Thumbnail.jpg');
  fs.mkdirSync(path.join(dir, 'ContentInfo', 'tdm-leco'), { recursive: true });
  fs.writeFileSync(path.join(dir, image), 'jpg');
  fs.writeFileSync(
    path.join(dir, 'layout.json'),
    JSON.stringify({ content: [{ path: 'a.bgl' }, { path: 'ContentInfo/tdm-leco/Thumbnail.jpg' }, { path: 'ContentInfo/tdm-leco/Listed-but-gone/thumbnail.png' }] }),
  );
  const pkg = await scan(root, 'tdm-airport-leco-a-coruna');
  assert.equal(pkg.thumbnail, path.join(dir, image));
});

test('spellings of one developer become one, and count as the same developer', () => {
  const a = entry('a', [WADD], { developer: 'iniBuilds' });
  const b = entry('b', [WADD], { developer: 'inibuilds' });
  const c = entry('c', [], { developer: 'iniBuilds' });
  unifyDevelopers([a, b, c]);
  assert.equal(b.developer, 'iniBuilds');
  findConflicts([a, b], []);
  assert.deepEqual(a.conflicts, []);
  assert.equal(a.companions.length, 1);
});

test('only scenery counts: MISC needs an airport, aircraft never qualify', async (t) => {
  const root = tempRoot(t);
  const airport = { 'a.bgl': buildBgl([{ ident: 'KRON', lat: 44, lon: -114 }]) };
  makePackage(root, 'misc-airport', { manifest: { content_type: 'MISC' }, bgls: airport });
  makePackage(root, 'misc-tool', { manifest: { content_type: 'MISC' } });
  makePackage(root, 'an-aircraft', { manifest: { content_type: 'AIRCRAFT' }, bgls: airport });
  assert.ok(await scan(root, 'misc-airport'));
  assert.equal(await scan(root, 'misc-tool'), null);
  assert.equal(await scan(root, 'an-aircraft'), null);
});

function entry(id, airports, overrides = {}) {
  return {
    stockAirportsOff: [],
    id,
    title: id,
    folderName: id,
    developer: id,
    enabled: 'enabled',
    airports,
    conflicts: [],
    companions: [],
    stockAirports: [],
    ...overrides,
  };
}

const WADD = { ident: 'WADD', lat: -8.7448, lon: 115.1654 };

test('two developers on one airport is a conflict, on both sides', () => {
  const a = entry('aerosoft', [WADD]);
  const b = entry('bbrothers', [WADD]);
  findConflicts([a, b], []);
  assert.equal(a.conflicts[0].ident, 'WADD');
  assert.equal(a.conflicts[0].with[0].id, 'bbrothers');
  assert.equal(b.conflicts[0].with[0].id, 'aerosoft');
});

test('one developer on one airport is a companion, not a conflict', () => {
  // vbcorp ships a zzz- patch named to load last.
  const a = entry('vbcorp-airport-kpga-page', [{ ident: 'KPGA', lat: 36.9, lon: -111.4 }], { developer: 'Vincent' });
  const b = entry('zzz-vbcorp-airport-kpga-page', [{ ident: 'KPGA', lat: 36.9, lon: -111.4 }], { developer: 'Vincent' });
  findConflicts([a, b], []);
  assert.deepEqual(a.conflicts, []);
  assert.equal(a.companions[0].with[0].id, b.id);
});

test('a disabled package conflicts with nothing, an unrecorded one still does', () => {
  const a = entry('a', [WADD]);
  const off = entry('off', [WADD], { enabled: 'disabled' });
  findConflicts([a, off], []);
  assert.deepEqual(a.conflicts, []);

  const c = entry('c', [WADD]);
  const unknown = entry('unknown', [WADD], { enabled: 'unknown' });
  findConflicts([c, unknown], []);
  assert.equal(c.conflicts.length, 1, 'the sim loads what is in Community');
});

test('location only decides when an ident is missing', () => {
  // Different idents a kilometre apart are different airports.
  const a = entry('a', [{ ident: 'OMDB', lat: 25.25, lon: 55.36 }]);
  const b = entry('b', [{ ident: 'OMDW', lat: 25.255, lon: 55.365 }]);
  findConflicts([a, b], []);
  assert.deepEqual(a.conflicts, []);

  const c = entry('c', [{ ident: 'EGLL', lat: 51.47, lon: -0.45 }]);
  const d = entry('d', [{ ident: null, lat: 51.472, lon: -0.455 }]);
  findConflicts([c, d], []);
  assert.equal(c.conflicts.length, 1);
});

test('one real airport under two different codes is still a conflict', () => {
  const made = { ident: 'PIT', lat: 45.62997, lon: -116.47498 };
  const real = { ident: 'O29', lat: 45.6297, lon: -116.4751 };
  locate(made);
  locate(real);
  const a = entry('a', [made]);
  const b = entry('b', [real]);
  findConflicts([a, b], []);
  assert.equal(a.conflicts.length, 1);
});

test('one code used on opposite sides of the world is two airports', () => {
  const a = entry('a', [{ ident: 'ABC', lat: 10, lon: 10 }]);
  const b = entry('b', [{ ident: 'ABC', lat: -40, lon: 150 }]);
  findConflicts([a, b], []);
  assert.deepEqual(a.conflicts, []);
});

test('sitting over a stock airport is noted, not treated as a conflict', () => {
  const a = entry('a', [{ ident: 'KJFK', lat: 40.6, lon: -73.8 }]);
  const stock = [parseStockAirport('fs24-asobo-airport-kjfk-new-york')];
  findConflicts([a], stock);
  assert.deepEqual(a.stockAirports, ['KJFK']);
  assert.deepEqual(a.conflicts, []);
});

test('a stock airport switched off in the sim is reported as off', () => {
  const a = entry('a', [{ ident: 'KJFK', lat: 40.6, lon: -73.8 }]);
  const b = entry('b', [{ ident: 'KLAX', lat: 33.9, lon: -118.4 }]);
  const stock = [
    { ...parseStockAirport('fs24-asobo-airport-kjfk-new-york'), enabled: 'disabled' },
    { ...parseStockAirport('fs24-asobo-airport-klax-losangeles'), enabled: 'enabled' },
  ];
  findConflicts([a, b], stock);
  assert.deepEqual(a.stockAirportsOff, ['KJFK']);
  assert.deepEqual(b.stockAirports, ['KLAX']);
  assert.deepEqual(b.stockAirportsOff, []);
});

test('stock airports are recognised from folder names only', () => {
  assert.equal(parseStockAirport('fs24-microsoft-airport-lppi-pico').ident, 'LPPI');
  assert.equal(parseStockAirport('fs24-asobo-airport-keb-nanwalek').ident, 'KEB');
  assert.equal(parseStockAirport('fs24-asobo-aircraft-c172'), null);
  assert.equal(parseStockAirport('fs20-flytampa-lasvegas-airport'), null);
});

test('an add-on airport says whether the sim has a handcrafted one there, by any of its codes', () => {
  const pkg = entry('a', [
    { ident: 'KJFK', lat: 40.6, lon: -73.8 },
    // Stored under its FAA code; the stock package uses the ICAO one.
    { ident: 'DET', aliases: ['KDET', 'DET'], lat: 42.4, lon: -83 },
    { ident: 'XYZ1', lat: 1, lon: 1 },
    { lat: 2, lon: 2 },
  ]);
  const stock = ['fs24-asobo-airport-kjfk-new-york', 'fs24-microsoft-airport-kdet-detroit'].map(parseStockAirport);
  markStockTiers([pkg], stock);
  assert.deepEqual(
    pkg.airports.map((airport) => airport.stockTier),
    ['handcrafted', 'handcrafted', 'generated', undefined],
    'no code means nothing to match, so no tier rather than a guess',
  );
  assert.deepEqual(finishPackage(pkg).stockTiers.sort(), ['Generated', 'Handcrafted']);
});

test('stock airports are listed once per code, placed by that code', (t) => {
  t.after(() => airportData.useIndex(null));
  airportData.useIndex({ airports: row('KAAA', 'Alpha Field', 10, 20, 'M'), places: PLACES });
  const list = stockAirportList([
    { ...parseStockAirport('fs20-asobo-airport-kaaa-alpha'), enabled: 'disabled' },
    { ...parseStockAirport('fs24-asobo-airport-kaaa-alpha'), enabled: 'enabled' },
    { ...parseStockAirport('fs24-asobo-airport-kzzz-nowhere'), enabled: 'enabled' },
  ]);
  assert.deepEqual(list.map((airport) => airport.ident), ['KAAA', 'KZZZ']);
  const [alpha, unknown] = list;
  assert.equal(alpha.name, 'Alpha Field');
  assert.equal(alpha.lat, 10);
  assert.equal(alpha.enabled, 'enabled', 'either version on means the airport is on');
  assert.equal(unknown.lat, undefined, 'a code the database lacks is kept, unplaced');
});

test('an unrecorded package says so rather than claiming to be enabled', () => {
  assert.equal(finishPackage(entry('a', [], { enabled: 'unknown' })).status, 'Not recorded');
  assert.equal(finishPackage(entry('a', [], { enabled: 'enabled' })).status, 'Enabled');
  assert.equal(finishPackage(entry('a', [], { enabled: 'disabled' })).status, 'Disabled');
});

test('scenery filters use their own facets, and search finds ICAO codes', async () => {
  const { facetGroups, visibleAircraft, SCENERY_FACETS } = await load('filters.mjs');
  const library = [
    finishPackage(entry('Aerosoft Bali', [WADD], { kindLabel: 'Airport', conflicts: [{}], source: 'Community' })),
    finishPackage(entry('Mumbai Landmarks', [], { kindLabel: 'Landmarks and objects', source: 'Community' })),
  ];
  const view = { filters: new Map(), search: '', hideDisabled: false };
  const overlaps = facetGroups(library, view, SCENERY_FACETS).find((group) => group.key === 'overlap');
  assert.deepEqual(overlaps.values.map((value) => value.value), ['Possible conflict']);

  const searched = visibleAircraft(library, { ...view, search: 'wadd' }, 'name', SCENERY_FACETS);
  assert.deepEqual(searched.map((pkg) => pkg.title), ['Aerosoft Bali']);
});

test('scenery is found by city or country, and filtered by country', async () => {
  const { facetGroups, visibleAircraft, toggleFilter, SCENERY_FACETS } = await load('filters.mjs');
  const bali = { ...WADD };
  locate(bali);
  const falls = [{ ident: 'ZM40', country: 'Zambia', continent: 'Africa', lat: -17.8, lon: 25.8 }, { ident: 'ZW55', country: 'Zimbabwe', continent: 'Africa', lat: -17.9, lon: 25.8 }];
  const library = [
    finishPackage(entry('Bali', [bali], { kindLabel: 'Airport' })),
    finishPackage(entry('Victoria Falls', falls, { kindLabel: 'Airport' })),
  ];
  const view = { filters: new Map(), search: '', hideDisabled: false };
  const find = (search) => visibleAircraft(library, { ...view, search }, 'name', SCENERY_FACETS).map((pkg) => pkg.title);
  assert.deepEqual(find('indonesia'), ['Bali']);
  assert.deepEqual(find('denpasar'), ['Bali']);

  // Detroit City is KDET to the sim and DET to the FAA. Either finds it.
  const detroit = { lat: 42.409, lon: -83.009 };
  locate(detroit);
  const city = finishPackage(entry('Detroit City', [detroit], { kindLabel: 'Airport' }));
  assert.ok(city.searchText.includes('kdet') && / det( |$)/.test(city.searchText), city.searchText);

  // A package in two countries is listed under both, and counted once in each.
  const countries = facetGroups(library, view, SCENERY_FACETS).find((group) => group.key === 'country');
  assert.deepEqual(countries.values.map((v) => `${v.value}:${v.count}`).sort(), ['Indonesia:1', 'Zambia:1', 'Zimbabwe:1']);
  const zambia = { ...view, filters: toggleFilter(view.filters, 'country', 'Zambia') };
  assert.deepEqual(visibleAircraft(library, zambia, 'name', SCENERY_FACETS).map((pkg) => pkg.title), ['Victoria Falls']);
});

test('coordinates and codes read naturally', async () => {
  const { formatCoordinates, airportCodes, statusNote } = await load('format.mjs');
  assert.equal(formatCoordinates({ lat: -8.7448, lon: 115.1654 }), '8.745° S, 115.165° E');
  const pkg = { airports: ['A', 'B', 'C', 'D', 'E'].map((ident) => ({ ident })) };
  assert.equal(airportCodes(pkg), 'A B C +2');
  assert.equal(airportCodes({ airports: [{ ident: null }] }), '');
  assert.ok(statusNote('Not recorded'));
  assert.equal(statusNote('Enabled'), null);
});

test('the newest Content.xml wins, wherever the sim keeps it', async (t) => {
  const { readContentState, stateFor } = require('../src/main/contentxml');
  const root = tempRoot(t);
  const old = path.join(root, 'Content.xml');
  fs.writeFileSync(old, '<Packages><Package name="communityfs20-some-airport" active="Activated"/></Packages>');
  fs.utimesSync(old, new Date('2025-08-12'), new Date('2025-08-12'));
  // MSFS 2024: one per profile, in a folder named after the account.
  fs.mkdirSync(path.join(root, 'pilot#1234'));
  fs.writeFileSync(
    path.join(root, 'pilot#1234', 'Content.xml'),
    '<Packages><Package name="communityfs20-some-airport" active="UserDisabled"/><Package name="communityfs24-new-airport" active="Activated"/><Package name="fs24-asobo-airport-kjfk-new-york-jfk" active="SystemDisabled"/></Packages>',
  );
  fs.mkdirSync(path.join(root, 'SceneryIndexes')); // a folder that is not a profile

  const states = await readContentState(root);
  assert.equal(stateFor(states, 'some-airport'), 'disabled', 'the stale file said enabled');
  assert.equal(stateFor(states, 'new-airport'), 'enabled', 'the stale file did not know it');
  assert.equal(stateFor(states, 'fs24-asobo-airport-kjfk-new-york-jfk'), 'disabled');
  assert.equal(stateFor(states, 'never-listed'), 'unknown');
});

test('a sim with only the old file still reads it', async (t) => {
  const { readContentState, stateFor } = require('../src/main/contentxml');
  const root = tempRoot(t);
  fs.writeFileSync(path.join(root, 'Content.xml'), '<Packages><Package name="some-airport" active="UserDisabled"/></Packages>');
  assert.equal(stateFor(await readContentState(root), 'some-airport'), 'disabled');
  assert.equal((await readContentState(path.join(root, 'missing'))).size, 0);
});
