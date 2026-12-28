'use strict';

// Fly: where airlines go from an airport, and with what.

const test = require('node:test');
const assert = require('node:assert/strict');

const { parseRoutes, loadRoutes } = require('../src/main/routes');
const { aircraftOn, routesFrom } = require('../src/main/fly');
const { FlyDesk, ownedAirports } = require('../src/main/flydesk');

const data = parseRoutes({
  legs: [
    'KLAX\tKBOS:AAL/B738 KSAN:AAL/A321*,SWA KPHX:FDX/B763*,KAL/B748/B748* YSSY:QFA/A388 KMIA:BAW^',
    'KBOS\tKLAX:AAL/B738',
    'EGLL\tEHAM:BAW,XXA LFPG:BAW',
    'OMDB\tOOMS:UAE EGLL:UAE',
  ].join('\n'),
  airlines: [
    'AAL\tAmerican Airlines\t\tB738 300 B77W 20',
    'SWA\tSouthwest Airlines\t\tB737 400 B738 200',
    'FDX\tFedEx Express\tF\tB763 100',
    'KAL\tKorean Air\t\tB748 10',
    'BAW\tBritish Airways\t\tA320 60 B77W 16 B738 2',
    'QFA\tQantas\t\tA388 10',
    'UAE\tEmirates\t\tB77W 120 A388 90',
    'XXA\tNo Fleet Air\t\t',
  ].join('\n'),
  types: [
    'B737\tBoeing 737\tnarrow\t100\t2600',
    'B738\tBoeing 737\tnarrow\t150\t2600',
    'B77W\tBoeing 777\twide\t700\t7500',
    'A320\tAirbus A320 family\tnarrow\t150\t2400',
    'A321\tAirbus A320 family\tnarrow\t150\t2400',
    'A388\tAirbus A380\twide\t700\t8000',
    'B763\tBoeing 767\twide\t200\t4500',
    'B748\tBoeing 747\twide\t700\t7500',
  ].join('\n'),
});
const on = (from, to, airline, nm) => aircraftOn(data, data.legs.get(from).get(to).find((leg) => leg.airline === airline), nm);

test('where the records name the aircraft, those and no others are given', () => {
  assert.deepEqual(on('KLAX', 'KBOS', 'AAL', 2264), [{ family: 'Boeing 737', kind: 'narrow', sure: 'flown', cargo: false }]);
});

test('freight is marked, unless passengers are carried in the same aircraft', () => {
  assert.equal(on('KLAX', 'KPHX', 'FDX', 320)[0].cargo, true);
  assert.deepEqual(on('KLAX', 'KPHX', 'KAL', 320), [{ family: 'Boeing 747', kind: 'wide', sure: 'flown', cargo: false }]);
});

test('elsewhere it is what the airline has in numbers and usually flies that far', () => {
  assert.deepEqual(on('EGLL', 'EHAM', 'BAW', 200), [{ family: 'Airbus A320 family', kind: 'narrow', sure: 'likely', cargo: false }]);
  assert.deepEqual(on('KLAX', 'KSAN', 'SWA', 120).map((a) => a.family), ['Boeing 737'], 'one entry for two sizes of 737');
});

test('an airline with only large aircraft flies its short routes with them', () => {
  assert.deepEqual(on('OMDB', 'OOMS', 'UAE', 190).map((a) => a.family), ['Airbus A380', 'Boeing 777']);
});

test('nothing is claimed for a leg far from any base, or an airline with no known aircraft', () => {
  assert.deepEqual(on('KLAX', 'KMIA', 'BAW', 2000), []);
  assert.deepEqual(on('EGLL', 'EHAM', 'XXA', 200), []);
});

/* ---------- from an airport ---------- */

const field = (ident, lat, lon, extra = {}) => ({ ident, aliases: [ident], lat, lon, name: ident, municipality: `City ${ident}`, ...extra });
const scenery = {
  packages: [
    { id: 'lax', enabled: 'enabled', airports: [field('KLAX', 33.94, -118.41)] },
    { id: 'off', enabled: 'disabled', airports: [field('KSAN', 32.73, -117.19)] },
    { id: 'two', enabled: 'enabled', airports: [field('KPHX', 33.43, -112.01), field(null, 1, 1), field('NOPOS', null, null), field('KSMO', 34.02, -118.45)] },
    { id: 'lax2', enabled: 'enabled', airports: [field('KLAX', 33.94, -118.41)] },
  ],
  stockAirports: [field('KBOS', 42.36, -71.01, { enabled: 'enabled' }), field('KLAX', 33.94, -118.41, { enabled: 'enabled' }), field('EGLL', 51.47, -0.46, { enabled: 'disabled' })],
};

test('owned airports are add-ons, then handcrafted ones, unless switched off', () => {
  assert.deepEqual(ownedAirports(scenery).map((a) => [a.ident, a.owned, a.packageId]), [
    ['KLAX', 'addon', 'lax'],
    ['KPHX', 'addon', 'two'],
    ['KSMO', 'addon', 'two'],
    ['KBOS', 'handcrafted', null],
  ]);
});

const desk = () => {
  const made = new FlyDesk(data);
  made.open({ scenery });
  return made;
};

test('the map starts with the owned airports that airlines fly from', () => {
  assert.deepEqual(desk().airports().map((a) => a.ident), ['KLAX', 'KBOS']);
  assert.deepEqual(new FlyDesk(data).airports(), []);
});

test('an airport gives every place airlines go, owned or not', () => {
  const { airport, routes } = desk().routes('KLAX');
  assert.equal(airport.ident, 'KLAX');
  assert.deepEqual(routes.slice(0, 2).map((r) => r.to.ident), ['KPHX', 'KBOS'], 'owned first, then the most airlines');
  assert.deepEqual(routes.map((r) => r.to.ident).sort(), ['KBOS', 'KMIA', 'KPHX', 'KSAN', 'YSSY']);
  const boston = routes.find((r) => r.to.ident === 'KBOS');
  assert.equal(boston.to.owned, 'handcrafted');
  assert.ok(boston.nm > 2200 && boston.nm < 2300);
  assert.deepEqual(boston.legs[0].airline, { code: 'AAL', name: 'American Airlines' });
  assert.equal(routes.find((r) => r.to.ident === 'KSAN').to.owned, null, 'switched off is not owned');
});

test('routes go on from an airport that is not owned, and nowhere from an unknown one', () => {
  assert.equal(desk().routes('OMDB').routes.length, 2);
  assert.equal(desk().routes('ZZZZ'), null);
});

test('an airport known by several codes is found by any of them', () => {
  const { routes } = routesFrom({ data, airport: field('XLAX', 33.94, -118.41, { aliases: ['XLAX', 'KLAX'] }), placeOf: (code) => field(code, 0, 0) });
  assert.equal(routes.length, 5);
});

test('a package says which of its airports have routes', () => {
  assert.deepEqual(desk().routed('lax'), ['KLAX']);
  assert.deepEqual(desk().routed('two'), []);
  assert.deepEqual(desk().routed('none'), []);
});

/* ---------- the bundled data ---------- */

test('the bundled data knows real airlines, aircraft and routes', () => {
  const real = loadRoutes();
  assert.equal(real.airlines.get('AAL').name, 'American Airlines');
  assert.ok(real.airlines.get('FDX').freight && !real.airlines.get('DAL').freight);
  assert.ok(real.legs.get('KATL').get('KLAX').find((l) => l.airline === 'DAL').flown.length > 0);
  const kinds = { B77W: 'wide', A388: 'wide', B738: 'narrow', B752: 'narrow', BCS3: 'narrow', CRJ9: 'regional', E75L: 'regional', AT76: 'turboprop', C208: 'turboprop', C402: 'piston' };
  for (const [type, kind] of Object.entries(kinds)) assert.equal(real.types.get(type).kind, kind, type);
  assert.equal(real.types.get('C208').family, 'Cessna Caravan');
  const gone = ['Continental Airlines', 'US Airways', 'Midwest Airlines'];
  const atDenver = [...real.legs.get('KDEN').values()].flat().map((l) => real.airlines.get(l.airline).name);
  assert.ok(atDenver.includes('United Airlines') && !gone.some((name) => atDenver.includes(name)), 'no airline that has gone');
  assert.ok(!real.legs.get('KIAD').has('KDCA'), 'no diversions');
});

test('real short hops by small aircraft are kept', () => {
  const real = loadRoutes();
  let small = 0;
  for (const out of real.legs.values()) for (const legs of out.values()) for (const leg of legs) if (leg.flown.some((f) => ['piston', 'turboprop'].includes(real.types.get(f.type).kind))) small += 1;
  assert.ok(small > 300, `${small}`);
});
