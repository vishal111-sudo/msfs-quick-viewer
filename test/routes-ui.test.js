'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../ui/lib/routes.mjs');
const LAX = { ident: 'KLAX', name: 'Los Angeles International Airport', municipality: 'Los Angeles', lat: 33.94, lon: -118.41 };
const BOS = { ident: 'KBOS', name: 'Logan', municipality: '', lat: 42.36, lon: -71.01 };
const SYD = { ident: 'YSSY', name: 'Sydney', municipality: 'Sydney', lat: -33.95, lon: 151.18 };

const plane = (family, kind, sure = 'flown', cargo = false) => ({ family, kind, sure, cargo });
const leg = (name, ...aircraft) => ({ airline: { code: name.slice(0, 3).toUpperCase(), name }, aircraft });
const ROUTES = [
  { to: { ...BOS, owned: 'addon' }, nm: 2264, legs: [leg('American', plane('Boeing 737', 'narrow'), plane('Boeing 777', 'wide')), leg('Delta', plane('Airbus A320 family', 'narrow'))] },
  { to: { ...SYD, owned: null }, nm: 6500, legs: [leg('Qantas', plane('Airbus A380', 'wide')), leg('United', plane('Boeing 787', 'wide', 'likely'))] },
  { to: { ident: 'KSBP', name: 'San Luis', municipality: 'San Luis Obispo', owned: 'handcrafted' }, nm: 150, legs: [leg('Tiny', plane('Cessna Caravan', 'turboprop')), leg('Mystery')] },
];
const codes = (rows) => rows.map((row) => row.to.ident);

test('with nothing chosen every route shows, short ones and unknown aircraft included', async () => {
  const { filterRoutes } = await load();
  const shown = filterRoutes(ROUTES, {});
  assert.deepEqual(codes(shown), ['KBOS', 'YSSY', 'KSBP']);
  assert.ok(shown.every((row) => !row.likely));
});

test('an aircraft keeps only its routes, and only the airlines flying it there', async () => {
  const { filterRoutes } = await load();
  const [row, ...rest] = filterRoutes(ROUTES, { family: 'Boeing 737' });
  assert.equal(rest.length, 0);
  assert.deepEqual(row.legs.map((l) => l.airline.name), ['American']);
  assert.deepEqual(row.legs[0].aircraft.map((a) => a.family), ['Boeing 737']);
  assert.equal(row.likely, false);
});

test('a route whose aircraft is only worked out is marked likely once an aircraft is asked for', async () => {
  const { filterRoutes } = await load();
  assert.equal(filterRoutes(ROUTES, { family: 'Boeing 787' })[0].likely, true);
  assert.equal(filterRoutes(ROUTES, { kind: 'wide' }).find((r) => r.to.ident === 'YSSY').likely, false, 'the A380 there is on record');
});

test('kind, airline, owned and search all narrow, together', async () => {
  const { filterRoutes } = await load();
  assert.deepEqual(codes(filterRoutes(ROUTES, { kind: 'turboprop' })), ['KSBP']);
  assert.deepEqual(codes(filterRoutes(ROUTES, { airline: 'QAN' })), ['YSSY']);
  assert.deepEqual(codes(filterRoutes(ROUTES, { airline: 'QAN', family: 'Boeing 787' })), []);
  assert.deepEqual(codes(filterRoutes(ROUTES, { owned: true })), ['KBOS', 'KSBP']);
  assert.deepEqual(codes(filterRoutes(ROUTES, { text: 'obispo' })), ['KSBP']);
});

test('each menu offers only what still leads somewhere, and keeps what is chosen', async () => {
  const { routeChoices } = await load();
  const values = (choices) => choices.map((choice) => choice.value);
  const open = routeChoices(ROUTES, {});
  assert.deepEqual(values(open.kinds), ['', 'wide', 'narrow', 'turboprop']);
  assert.deepEqual(values(open.families), ['', 'Airbus A320 family', 'Airbus A380', 'Boeing 737', 'Boeing 777', 'Boeing 787', 'Cessna Caravan']);
  const wide = routeChoices(ROUTES, { kind: 'wide' });
  assert.deepEqual(values(wide.families), ['', 'Airbus A380', 'Boeing 777', 'Boeing 787']);
  assert.deepEqual(wide.airlines.map((c) => c.label), ['All airlines', 'American', 'Qantas', 'United']);
  const gone = routeChoices(ROUTES, { family: 'Boeing 747' }, { airline: 'x' });
  assert.ok(values(gone.families).includes('Boeing 747'));
});

test('a chosen airline still has its name at an airport it does not serve', async () => {
  const { routeChoices } = await load();
  const { airlines } = routeChoices(ROUTES, { airline: 'KLM', airlineName: 'KLM Royal' });
  assert.ok(airlines.some((choice) => choice.value === 'KLM' && choice.label === 'KLM Royal'));
});

test('a route is drawn as a curve from end to end', async () => {
  const { routeLines } = await load();
  const { project } = await import('../ui/lib/map.mjs');
  const [line, ...rest] = routeLines(LAX, BOS);
  assert.equal(rest.length, 0);
  assert.ok(Math.abs(line[0][0] - project(LAX.lat, LAX.lon)[0]) < 0.01);
  assert.ok(Math.abs(line.at(-1)[1] - project(BOS.lat, BOS.lon)[1]) < 0.01);
  const straight = (project(LAX.lat, LAX.lon)[1] + project(BOS.lat, BOS.lon)[1]) / 2;
  assert.ok(line[Math.floor(line.length / 2)][1] < straight, 'it bows toward the pole');
});

test('a route over the date line leaves one edge and comes in at the other', async () => {
  const { routeLines } = await load();
  const lines = routeLines(SYD, LAX);
  assert.equal(lines.length, 2);
  assert.ok(lines[0].at(-1)[0] > 990 && lines[1][0][0] < 10);
});

test('aircraft are listed with cargo and guesses said out loud', async () => {
  const { aircraftText, cityOf } = await load();
  assert.equal(aircraftText([plane('Boeing 737', 'narrow'), plane('Boeing 767', 'wide', 'flown', true)]), 'Boeing 737, Boeing 767 cargo');
  assert.equal(aircraftText([plane('Boeing 787', 'wide', 'likely')]), 'Likely Boeing 787');
  assert.equal(aircraftText([]), 'Aircraft not known');
  assert.equal(cityOf(LAX), 'Los Angeles');
  assert.equal(cityOf(BOS), 'Logan');
});
