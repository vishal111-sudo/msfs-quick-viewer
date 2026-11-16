'use strict';

// Naming stock aircraft by search: what is believed, what is refused, and
// that a search result never outranks the written catalog. No network: the
// lookups below are answered by a stand-in for Wikidata.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { identifySlugs, readIdentified, accept, categoryFor } = require('../src/main/identify');
const catalog = require('../src/main/data/aircraft-catalog');
const { parseStreamedName } = require('../src/main/parsers/streamed');

const item = (id) => ({ mainsnak: { datavalue: { value: { id } } } });

/** A tiny Wikidata: search text -> entity ids, and the entities themselves. */
function fakeWikidata({ searches, entities }) {
  const calls = [];
  const fetchJson = async (params) => {
    calls.push(params);
    if (params.list === 'search') {
      const query = params.srsearch.replace(/ haswbstatement:.*$/, '');
      return { query: { search: (searches[query] || []).map((title) => ({ title })) } };
    }
    return { entities: Object.fromEntries(params.ids.split('|').map((id) => [id, entities[id]])) };
  };
  return { fetchJson, calls };
}

const L39 = {
  id: 'Q1',
  labels: { en: { value: 'Aero L-39 Albatros' } },
  aliases: { en: [{ value: 'L-39' }] },
  descriptions: { en: { value: 'trainer aircraft family by Aero' } },
  claims: { P279: [item('Q10')], P176: [item('Q20')] },
  sitelinks: { enwiki: { title: 'Aero L-39 Albatros' } },
};
const WORLD = {
  searches: { l39: ['Q1'], 'l 39': ['Q1'], spirit: ['Q2'], 'c 400': ['Q3'], t6: ['Q4', 'Q5'], seastar: ['Q6'] },
  entities: {
    Q1: L39,
    Q2: { id: 'Q2', labels: { en: { value: 'Northrop B-2 Spirit' } }, claims: {} },
    Q3: { id: 'Q3', labels: { en: { value: 'Boeing 747-400' } }, claims: {} },
    Q4: { id: 'Q4', labels: { en: { value: 'Antonov A-9' } }, claims: {} },
    Q5: { id: 'Q5', labels: { en: { value: 'North American T-6 Texan' } }, claims: {} },
    Q6: { id: 'Q6', labels: { en: { value: 'Lockheed T2V SeaStar' } }, aliases: { en: [] }, claims: {} },
    Q10: { labels: { en: { value: 'jet trainer' } } },
    Q20: { labels: { en: { value: 'Aero Vodochody' } } },
  },
};

function tempFile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msfsqv-identify-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'identified.json');
}

test('a racer is named for its aircraft, keeping the paint name', async () => {
  const { fetchJson } = fakeWikidata(WORLD);
  const found = await identifySlugs(['l39-reno-athena'], { fetchJson });
  const entry = found.get('l39-reno-athena');
  assert.equal(entry.name, 'Aero L-39 Albatros (Reno Athena)');
  assert.equal(entry.category, 'Military');
  assert.equal(entry.manufacturer, 'Aero Vodochody');
  assert.equal(entry.wiki, 'Aero L-39 Albatros');
  assert.equal(entry.identifiedBy, 'search', 'never passed off as known');
  assert.equal(entry.matched, 'Aero L-39 Albatros');
});

test('matches the real search gave wrongly are refused', async () => {
  const { fetchJson } = fakeWikidata(WORLD);
  const found = await identifySlugs(['spirit-of-st-louis', 'c400-corvalis', 'seastar'], { fetchJson });
  // Cut down to "spirit", which names no model: the B-2 is not believed.
  assert.equal(found.has('spirit-of-st-louis'), false);
  // "c400" is a designation, and "Boeing 747-400" does not contain it.
  assert.equal(found.has('c400-corvalis'), false);
  // One bare word must be the entry's whole name, not a word inside it.
  assert.equal(found.has('seastar'), false);
});

test('the best-ranked result is not taken on trust when a later one fits', async () => {
  const { fetchJson } = fakeWikidata(WORLD);
  const found = await identifySlugs(['t6-reno-sixcat'], { fetchJson });
  assert.equal(found.get('t6-reno-sixcat').matched, 'North American T-6 Texan');
});

test('the rules for believing a match', () => {
  assert.equal(accept(['l39', 'reno', 'athena'], 1, ['Aero L-39 Albatros']), true);
  assert.equal(accept(['tbm930'], 1, ['Daher TBM 930']), true);
  assert.equal(accept(['mu2'], 1, ['Mitsubishi MU-2']), true);
  assert.equal(accept(['savage', 'shockultra'], 1, ['North American AJ Savage']), false, 'words dropped, no designation left');
  assert.equal(accept(['e330'], 1, ['Sukhoi Su-1']), false);
  assert.equal(accept(['wasp'], 1, ['Westland Wasp']), false, 'a word inside a longer name');
  assert.equal(accept(['blimp'], 1, ['blimp']), true);
  assert.equal(accept(['savage', 'cub'], 2, ['Zlin Savage Cub']), true);
});

test('names shared by many racers are searched once, and answers are kept', async (t) => {
  const cacheFile = tempFile(t);
  const first = fakeWikidata(WORLD);
  const slugs = ['l39-reno-athena', 'l39-reno-blueice', 'l39-reno-sarance'];
  await identifySlugs(slugs, { cacheFile, fetchJson: first.fetchJson });
  const searchesFor = (calls, query) => calls.filter((c) => c.list === 'search' && c.srsearch.replace(/ haswbstatement:.*$/, '') === query).length;
  assert.equal(searchesFor(first.calls, 'l39'), 1);
  assert.equal(searchesFor(first.calls, 'l39 reno'), 1);

  // A later run asks nothing: hits and misses are both remembered.
  const second = fakeWikidata(WORLD);
  const again = await identifySlugs([...slugs, 'never-heard-of-it'], { cacheFile, fetchJson: second.fetchJson });
  assert.equal(again.size, 3);
  const third = fakeWikidata(WORLD);
  await identifySlugs([...slugs, 'never-heard-of-it'], { cacheFile, fetchJson: third.fetchJson });
  assert.equal(third.calls.length, 0);
  assert.equal((await readIdentified(cacheFile)).size, 3);
});

test('offline, or with the network failing, nothing is invented or recorded', async (t) => {
  const cacheFile = tempFile(t);
  const none = await identifySlugs(['l39-reno-athena'], { cacheFile, online: false, fetchJson: async () => assert.fail('went online') });
  assert.equal(none.size, 0);

  const failed = await identifySlugs(['l39-reno-athena'], { cacheFile, fetchJson: async () => { throw new Error('offline'); } });
  assert.equal(failed.size, 0);
  // Not remembered as a miss: the next run with a connection still looks.
  const { fetchJson } = fakeWikidata(WORLD);
  assert.equal((await identifySlugs(['l39-reno-athena'], { cacheFile, fetchJson })).size, 1);
});

test('the written catalog always outranks a search result', (t) => {
  t.after(() => catalog.setSearched(null));
  catalog.setSearched(new Map([
    ['a320neo', { name: 'Something Else', identifiedBy: 'search', matched: 'Something Else' }],
    ['l39-reno-athena', { name: 'Aero L-39 Albatros (Reno Athena)', category: 'Military', identifiedBy: 'search', matched: 'Aero L-39 Albatros' }],
  ]));
  const known = parseStreamedName('fs24-asobo-aircraft-a320neo');
  assert.equal(known.name, 'A320neo');
  assert.equal(known.identifiedBy, undefined);

  const searched = parseStreamedName('fs24-asobo-aircraft-l39-reno-athena');
  assert.equal(searched.name, 'Aero L-39 Albatros (Reno Athena)');
  assert.equal(searched.identifiedBy, 'search');

  catalog.setSearched(null);
  assert.equal(parseStreamedName('fs24-asobo-aircraft-l39-reno-athena').identifiedBy, undefined);
});

test('categories come from what the entry is called', () => {
  assert.equal(categoryFor({ classes: ['utility helicopter'], description: '' }), 'Helicopter');
  assert.equal(categoryFor({ classes: [], description: 'two-seat sailplane' }), 'Glider');
  assert.equal(categoryFor({ classes: ['executive aircraft'], description: 'single turboprop' }), 'Turboprop', 'executive is not a jet');
  assert.equal(categoryFor({ classes: ['airliner'], description: '', firstFlight: 1935 }), 'Airliner');
  assert.equal(categoryFor({ classes: ['monoplane'], description: '', firstFlight: 1927 }), 'Vintage');
  assert.equal(categoryFor({ classes: ['monoplane'], description: '' }), undefined, 'unknown stays unknown');
});
