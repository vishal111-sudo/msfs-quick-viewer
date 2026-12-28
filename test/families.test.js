'use strict';

// Which aircraft share a card. Two cards for one aircraft is a small mistake;
// two aircraft in one card hides something, so unsure means apart.

const test = require('node:test');
const assert = require('node:assert/strict');

const { familyFor } = require('../src/main/families');
const { BY_TYPE, BY_STOCK } = require('../src/main/data/families');
const { CATALOG } = require('../src/main/data/aircraft-catalog');

const family = (record) => familyFor({ id: 'x', ...record }).familyName;
const key = (record) => familyFor({ id: 'x', ...record }).familyKey;

test('models of one family share it, whoever made them', () => {
  assert.equal(family({ name: 'Boeing 737-800BCF', icaoType: 'B738' }), 'Boeing 737');
  assert.equal(family({ name: 'Studio 737-MAX8 (166Seats)', icaoType: 'B38M' }), 'Boeing 737');
  assert.equal(family({ name: 'Boeing 737 MAX', sealed: true, stockSlug: 'b737max' }), 'Boeing 737');
});

test('a model name that is a designator will do when no type is given', () => {
  assert.equal(family({ name: 'McDonnell Douglas MD-11F', model: 'MD-11F' }), 'McDonnell Douglas MD-11');
  assert.equal(family({ name: 'Airbus A319', model: 'A319' }), 'Airbus A320 family');
});

test('the type designator outranks the name', () => {
  assert.equal(family({ name: 'A319 lookalike', model: 'A319', icaoType: 'B738' }), 'Boeing 737');
});

test('special editions of a stock aircraft join it', () => {
  assert.equal(key({ name: 'P-51D (Reno Voodoo)', sealed: true, stockSlug: 'p51d-reno-voodoo' }), key({ name: 'P-51D', sealed: true, stockSlug: 'p51d' }));
});

test('an unlisted designator still groups its own', () => {
  assert.equal(key({ name: 'Thing One', icaoType: 'ZZ9' }), key({ name: 'Thing Two', icaoType: 'ZZ9' }));
});

test('unlisted names stay apart, unless only the brackets differ', () => {
  assert.notEqual(key({ name: 'Maker Thing 5' }), key({ name: 'Maker Thing 6' }));
  assert.equal(key({ name: 'Maker Thing 5 (Tundra)' }), key({ name: 'Maker Thing 5' }));
  assert.equal(family({ name: 'Maker Thing 5 (Tundra)' }), 'Maker Thing 5');
});

test('the lists are well formed and name real stock aircraft', () => {
  for (const code of Object.keys(BY_TYPE)) assert.match(code, /^[A-Z][A-Z0-9]{1,3}$/);
  for (const slug of Object.keys(BY_STOCK)) {
    assert.ok(Object.keys(CATALOG).some((s) => s === slug || s.startsWith(`${slug}-`)), `${slug} is not a stock aircraft`);
  }
});

test('a designator or family name that begins the name is enough', () => {
  assert.equal(family({ name: 'Piper PA24-250 IFD', model: 'PA24-250 IFD' }), 'Piper PA-24 Comanche');
  assert.equal(family({ name: 'Airbus A300-600 Freighter', model: 'A300-600F' }), 'Airbus A300');
  assert.equal(family({ name: 'Boeing 7370 Concept', model: '7370' }), 'Boeing 7370 Concept', 'a longer number is another aircraft');
});
