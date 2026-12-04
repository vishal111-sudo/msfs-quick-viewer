'use strict';

// What powers a stock aircraft: Wikidata's "powered by" where it has one, the
// category where the category names the engine, otherwise unknown. No
// network: a stand-in answers for Wikidata.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { enginesFor, readEngines, engineFromCategory, engineKind } = require('../src/main/stockengines');

const powered = (id, amount) => ({
  mainsnak: { datavalue: { value: { id } } },
  qualifiers: amount ? { P1114: [{ datavalue: { value: { amount: `+${amount}` } } }] } : undefined,
});
const aircraft = (title, statements) => ({ sitelinks: { enwiki: { title } }, claims: statements ? { P516: statements } : {} });
const engine = (label, description) => ({ labels: { en: { value: label } }, descriptions: { en: { value: description } } });

const AIRCRAFT = {
  'Airbus A330': aircraft('Airbus A330', [powered('E1', 2), powered('E2', 2)]),
  'Cessna 208 Caravan': aircraft('Cessna 208 Caravan', [powered('E3', 1)]),
  'Airbus A320neo family': aircraft('Airbus A320neo family', [powered('E1')]),
  'Mixed Offerings': aircraft('Mixed Offerings', [powered('E1', 2), powered('E3', 2)]),
  'Douglas DC-3': aircraft('Douglas DC-3', [powered('E4', 2)]),
  'Cessna 172': aircraft('Cessna 172'),
};
const ENGINES = {
  E1: engine('General Electric CF6', 'turbofan aircraft engine family'),
  E2: engine('Rolls-Royce Trent 700', '1990s British turbofan aircraft engine'),
  E3: engine('PT6A-114', 'turboprop engine model by Pratt & Whitney Canada'),
  E4: engine('Twin Wasp S1C3G', 'engine model by Pratt & Whitney'),
};

function fakeWikidata({ fail = false } = {}) {
  const calls = [];
  const fetchJson = async (params) => {
    calls.push(params);
    if (fail) throw new Error('offline');
    if (params.titles) return { entities: Object.fromEntries(params.titles.split('|').filter((t) => AIRCRAFT[t]).map((t, i) => [`Q${i}`, AIRCRAFT[t]])) };
    return { entities: Object.fromEntries(params.ids.split('|').map((id) => [id, ENGINES[id]])) };
  };
  return { fetchJson, calls };
}

function tempFile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msfsqv-engines-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'engines.json');
}

test('engine kind and count come from the "powered by" statements', async () => {
  const { fetchJson } = fakeWikidata();
  const found = await enginesFor(['Airbus A330', 'Cessna 208 Caravan'], { fetchJson });
  assert.deepEqual(found.get('Airbus A330'), { engineType: 'Jet', engineCount: 2 }, 'two engine options, both turbofans, both x2');
  assert.deepEqual(found.get('Cessna 208 Caravan'), { engineType: 'Turboprop', engineCount: 1 });
});

test('a kind with no stated count gives the kind alone', async () => {
  const { fetchJson } = fakeWikidata();
  assert.deepEqual((await enginesFor(['Airbus A320neo family'], { fetchJson })).get('Airbus A320neo family'), { engineType: 'Jet' });
});

test('nothing is claimed when the data does not settle it', async () => {
  const { fetchJson } = fakeWikidata();
  const found = await enginesFor(['Mixed Offerings', 'Douglas DC-3', 'Cessna 172', 'No Such Article'], { fetchJson });
  assert.equal(found.has('Mixed Offerings'), false, 'offered as a jet and as a turboprop');
  assert.equal(found.has('Douglas DC-3'), false, 'the engine entry does not say what kind it is');
  assert.equal(found.has('Cessna 172'), false, 'no "powered by" at all');
  assert.equal(found.has('No Such Article'), false);
});

test('however many aircraft, the requests are batched', async () => {
  const { fetchJson, calls } = fakeWikidata();
  await enginesFor(Object.keys(AIRCRAFT), { fetchJson });
  assert.equal(calls.length, 2, 'one for the aircraft, one for their engines');
});

test('answers and misses are kept, so each title is asked once', async (t) => {
  const cacheFile = tempFile(t);
  await enginesFor(['Airbus A330', 'Cessna 172'], { cacheFile, fetchJson: fakeWikidata().fetchJson });
  const second = fakeWikidata();
  const found = await enginesFor(['Airbus A330', 'Cessna 172'], { cacheFile, fetchJson: second.fetchJson });
  assert.equal(second.calls.length, 0);
  assert.equal(found.size, 1);
  assert.equal((await readEngines(cacheFile)).get('Airbus A330').engineType, 'Jet');
});

test('a failed lookup records nothing, and offline asks nothing', async (t) => {
  const cacheFile = tempFile(t);
  assert.equal((await enginesFor(['Airbus A330'], { cacheFile, fetchJson: fakeWikidata({ fail: true }).fetchJson })).size, 0);
  assert.equal((await enginesFor(['Airbus A330'], { cacheFile, online: false, fetchJson: async () => assert.fail('went online') })).size, 0);
  // Not remembered as a miss.
  assert.equal((await enginesFor(['Airbus A330'], { cacheFile, fetchJson: fakeWikidata().fetchJson })).size, 1);
});

test('only categories that name the engine imply one', () => {
  assert.equal(engineFromCategory('Piston'), 'Piston');
  assert.equal(engineFromCategory('Turboprop'), 'Turboprop');
  assert.equal(engineFromCategory('Glider'), 'None');
  assert.equal(engineFromCategory('Business Jet'), 'Jet');
  // An ATR is an airliner and a turboprop; a Bell 47 is a piston helicopter.
  for (const category of ['Airliner', 'Helicopter', 'Military', 'Vintage', 'Cargo', 'Ultralight', 'Other']) {
    assert.equal(engineFromCategory(category), null, category);
  }
});

test('an engine entry is read for its kind, not guessed', () => {
  assert.equal(engineKind('TF34 military turbofan engine'), 'Jet');
  assert.equal(engineKind('T53-L-11 turboshaft engine model by Lycoming'), 'Turbine');
  assert.equal(engineKind('R-1830 Twin Wasp 14-cylinder radial piston engine'), 'Piston');
  assert.equal(engineKind('Honeywell HTF7000 aircraft engine'), null);
});

test('in a scan, the lookup comes first, then the category, else unknown', async (t) => {
  const { scanAll } = require('../src/main/scanner');
  // Stock packages are a folder name and nothing readable.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'msfsqv-stock-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const name of ['fs24-asobo-aircraft-c172sp-classic', 'fs24-asobo-aircraft-a320neo', 'fs24-asobo-aircraft-tbm930']) {
    fs.mkdirSync(path.join(root, 'StreamedPackages', name), { recursive: true });
  }
  const find = (scan, word) => scan.aircraft.find((a) => a.name.includes(word));

  const plain = await scanAll({ roots: [root] });
  assert.equal(plain.aircraft.length, 3);
  assert.equal(find(plain, '172').engineType, 'Piston');
  assert.equal(find(plain, '172').engineSource, 'category');
  assert.equal(find(plain, 'TBM').engineType, 'Turboprop');
  assert.equal(find(plain, 'A320').engineType, 'Unknown', 'an airliner may be a jet or a turboprop');
  assert.equal(find(plain, 'A320').engineSource, undefined);

  const airbus = find(plain, 'A320');
  const looked = await scanAll({ roots: [root], stockEngines: new Map([[airbus.wiki || airbus.name, { engineType: 'Jet', engineCount: 2 }]]) });
  assert.equal(find(looked, 'A320').engineType, 'Jet');
  assert.equal(find(looked, 'A320').engineCount, 2);
  assert.equal(find(looked, 'A320').engineLabel, 'Twin Jet');
  assert.equal(find(looked, 'A320').engineSource, 'search');
  assert.equal(find(looked, '172').engineSource, 'category', 'untouched by a lookup for a different aircraft');

  // A scan given no lookup results does not inherit the last scan's.
  const after = await scanAll({ roots: [root] });
  assert.equal(find(after, 'A320').engineType, 'Unknown');
});
