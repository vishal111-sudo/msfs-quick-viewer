'use strict';

// Families in the library: what a card says and which shelf it sits on.

const test = require('node:test');
const assert = require('node:assert/strict');

const load = (file) => import(require('node:url').pathToFileURL(require('node:path').join(__dirname, '..', 'ui', 'lib', file)));

const version = (name, extra = {}) => ({
  id: name,
  name,
  familyKey: 'Boeing 737',
  familyName: 'Boeing 737',
  category: 'Airliner',
  control: 'yoke',
  liveryCount: 2,
  developer: 'Studio',
  enabled: true,
  searchText: name.toLowerCase(),
  ...extra,
});
const LIBRARY = [
  version('Boeing 737-800'),
  version('Boeing 737-800BCF', { category: 'Cargo' }),
  version('Boeing 737-800 BBJ2'),
  version('Maker Thing 5 (Tundra)', { familyKey: 'name:maker thing 5', familyName: 'Maker Thing 5', category: 'Other', control: 'stick', liveryCount: 0 }),
  version('Heli', { familyKey: 'name:heli', familyName: 'Heli', category: 'Helicopter', control: 'cyclic' }),
];

test('every aircraft is on exactly one card', async () => {
  const { groupFamilies } = await load('families.mjs');
  const families = groupFamilies(LIBRARY, LIBRARY);
  assert.deepEqual(families.flatMap((f) => f.versions.map((v) => v.id)).sort(), LIBRARY.map((v) => v.id).sort());
  assert.equal(families.length, 3);
  assert.equal(families[0].liveryCount, 6);
  assert.equal(families[0].category, 'Airliner', 'the most common one');
});

test('a card names the family, or the one version a search found', async () => {
  const { groupFamilies, cardTitle } = await load('families.mjs');
  const [all] = groupFamilies(LIBRARY, LIBRARY);
  assert.equal(cardTitle(all), 'Boeing 737');
  const [found] = groupFamilies(LIBRARY.filter((v) => v.searchText.includes('bcf')), LIBRARY);
  assert.equal(cardTitle(found), 'Boeing 737-800BCF');
  assert.equal(found.total, 3);
  assert.equal(found.category, 'Airliner', 'a search does not move the family to another shelf');
});

test('an aircraft alone in its family keeps its full name', async () => {
  const { groupFamilies, cardTitle } = await load('families.mjs');
  assert.equal(cardTitle(groupFamilies(LIBRARY, LIBRARY)[1]), 'Maker Thing 5 (Tundra)');
});

test('versions that need different hardware make the card Mixed', async () => {
  const { groupFamilies } = await load('families.mjs');
  const control = (kinds) => {
    const list = kinds.map((kind, i) => version(`v${i}`, { control: kind }));
    return groupFamilies(list, list)[0].control;
  };
  assert.equal(control(['yoke', 'yoke']), 'Yoke');
  assert.equal(control(['stick', 'sidestick']), 'Stick', 'both are a stick on the desk');
  assert.equal(control(['yoke', 'stick']), 'Mixed');
  assert.equal(control(['yoke', 'unknown']), 'Yoke', 'an unknown does not make it mixed');
});

test('shelves run from the fullest down, with Other last', async () => {
  const { groupFamilies, shelvesOf } = await load('families.mjs');
  const extra = [1, 2, 3].map((n) => version(`Odd ${n}`, { familyKey: `name:odd ${n}`, familyName: `Odd ${n}`, category: 'Other' }));
  const list = [...LIBRARY, ...extra];
  const shelves = shelvesOf(groupFamilies(list, list));
  assert.equal(shelves.at(-1).key, 'Other');
  assert.equal(shelves.reduce((sum, shelf) => sum + shelf.items.length, 0), 6);
});

test('families sort by their own totals', async () => {
  const { groupFamilies, sortFamilies } = await load('families.mjs');
  const families = groupFamilies(LIBRARY, LIBRARY);
  assert.equal(sortFamilies(families, 'liveries')[0].name, 'Boeing 737');
  assert.equal(sortFamilies(families, 'name')[1].name, 'Heli');
  assert.deepEqual(sortFamilies(families, 'aircraft'), families, 'the scanner’s order');
});

test('the cover is the first version that has a picture', async () => {
  const { coverOf } = await load('families.mjs');
  const versions = [version('a'), version('b', { thumbnailUrl: 'b.png' }), version('c')];
  assert.equal(coverOf(versions, () => null), 'b.png');
  assert.equal(coverOf(versions, (id) => (id === 'a' ? { url: 'a.jpg' } : null)), 'a.jpg');
  assert.equal(coverOf(versions, (id) => (id === 'b' ? { url: 'mine.png', origin: 'override' } : null)), 'mine.png', 'a picture chosen by hand wins');
  assert.equal(coverOf([version('a')], () => null), null);
});

test('scenery shelves by continent hold every package once', async () => {
  const { continentShelves } = await load('families.mjs');
  const packages = [{ id: 1, continents: ['Europe', 'Asia'] }, { id: 2, continents: ['Asia'] }, { id: 3, continents: [] }];
  const shelves = continentShelves(packages);
  assert.equal(shelves.flatMap((s) => s.items).length, 3);
  assert.equal(shelves.at(-1).label, 'No location');
});

test('the Windows accent stays readable on either theme', async () => {
  const { accentFor, contrast } = await load('accent.mjs');
  for (const hex of ['0078d4', '000000', 'ffffff', 'ffb900', '4c4a48', '10893e', 'e81123']) {
    for (const theme of ['dark', 'light']) {
      const { accent, onAccent, ground } = accentFor(hex, theme);
      assert.ok(contrast(accent, ground) >= 4.5, `${hex} on ${theme}`);
      assert.ok(contrast(onAccent, accent) >= 4.5, `text on ${hex}, ${theme}`);
    }
  }
  assert.equal(accentFor('not a colour', 'dark'), null);
});
