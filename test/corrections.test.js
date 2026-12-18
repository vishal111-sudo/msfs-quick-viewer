'use strict';

// Naming a stock aircraft by hand: what is stored, and that it outranks the
// built-in list and any search. No network: Wikidata is a stand-in.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { readCorrections, saveCorrection, cleanEntry } = require('../src/main/corrections');
const { searchAircraft, entryForItem } = require('../src/main/identify');
const catalog = require('../src/main/data/aircraft-catalog');
const { parseStreamedName } = require('../src/main/parsers/streamed');

function tempFile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msfsqv-corrections-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'aircraft-corrections.json');
}

const item = (id) => ({ mainsnak: { datavalue: { value: { id } } } });
const ENTITIES = {
  Q5: {
    id: 'Q5',
    labels: { en: { value: 'North American T-6 Texan' } },
    descriptions: { en: { value: 'trainer aircraft' } },
    claims: { P279: [item('Q10')], P176: [item('Q20')] },
    sitelinks: { enwiki: { title: 'North American T-6 Texan' } },
  },
  Q4: { id: 'Q4', labels: { en: { value: 'Antonov A-9' } }, descriptions: { en: { value: 'glider' } }, claims: {} },
  Q10: { labels: { en: { value: 'military trainer aircraft' } } },
  Q20: { labels: { en: { value: 'North American Aviation' } } },
};
const fetchJson = async (params) =>
  params.list === 'search'
    ? { query: { search: [{ title: 'Q4' }, { title: 'Q5' }, { title: 'not-an-id' }] } }
    : { entities: Object.fromEntries(params.ids.split('|').map((id) => [id, ENTITIES[id]])) };

test('a correction is stored, read back, and removed', async (t) => {
  const file = tempFile(t);
  await saveCorrection(file, 't6-reno-almost-time', { name: 'T-6 Texan (Almost Time)', manufacturer: 'North American', category: 'Military' });
  const read = await readCorrections(file);
  assert.equal(read.get('t6-reno-almost-time').name, 'T-6 Texan (Almost Time)');
  assert.equal(read.get('t6-reno-almost-time').identifiedBy, 'hand');

  await saveCorrection(file, 't6-reno-almost-time', null);
  assert.equal((await readCorrections(file)).size, 0);
});

test('only what the app uses is kept, and nonsense is refused', () => {
  const entry = cleanEntry({ name: '  Grand   Caravan ', category: 'Spaceship', wikidata: 'javascript:1', extra: 'x' });
  assert.equal(entry.name, 'Grand Caravan');
  assert.equal(entry.category, undefined, 'a category the app does not have');
  assert.equal(entry.wikidata, undefined);
  assert.equal('extra' in entry, false);
  assert.equal(cleanEntry({ name: '   ' }), null, 'no name, nothing to save');
  assert.equal(cleanEntry({ name: 'x'.repeat(500) }).name.length, 120);
});

test('a correction is filed only under a stock folder slug', async (t) => {
  const file = tempFile(t);
  await assert.rejects(saveCorrection(file, '../../evil', { name: 'x' }));
  await assert.rejects(saveCorrection(file, '', { name: 'x' }));
});

test('a correction outranks the built-in list and any search', (t) => {
  t.after(() => {
    catalog.setCorrected(null);
    catalog.setSearched(null);
  });
  // b787-10 is in the built-in list; the person says otherwise.
  assert.ok(catalog.CATALOG['b787-10'], 'the test needs an entry the built-in list has');
  catalog.setSearched(new Map([['b787-10', { name: 'Searched', identifiedBy: 'search' }]]));
  catalog.setCorrected(new Map([['b787-10', cleanEntry({ name: 'My Dreamliner', manufacturer: 'Boeing' })]]));
  const parsed = parseStreamedName('fs20-asobo-aircraft-b787-10');
  assert.equal(parsed.name, 'My Dreamliner');
  assert.equal(parsed.identifiedBy, 'hand');

  catalog.setCorrected(null);
  assert.equal(parseStreamedName('fs20-asobo-aircraft-b787-10').name, '787-10 Dreamliner', 'undo puts the app’s own name back');
});

test('a typed search offers the person every aircraft it finds, unfiltered', async () => {
  const results = await searchAircraft('t6', fetchJson);
  assert.deepEqual(
    results.map((result) => result.label),
    ['Antonov A-9', 'North American T-6 Texan'],
    'the person chooses, so nothing is dropped as unlikely; ids that are not items are',
  );
  assert.equal(results[1].description, 'trainer aircraft');
  assert.deepEqual(await searchAircraft('   ', fetchJson), []);
});

test('a chosen item becomes a full entry', async () => {
  const entry = await entryForItem('Q5', fetchJson);
  assert.equal(entry.name, 'North American T-6 Texan');
  assert.equal(entry.manufacturer, 'North American Aviation');
  assert.equal(entry.category, 'Military');
  assert.equal(entry.wiki, 'North American T-6 Texan');
  assert.equal(entry.wikidata, 'Q5');
  assert.equal(await entryForItem('Q5|Q4', fetchJson), null, 'one item id only');
});
