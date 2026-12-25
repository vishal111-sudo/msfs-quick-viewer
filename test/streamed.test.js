'use strict';

// Which stock (encrypted) packages count as aircraft. Most say so in their
// name; some do not, and then the airframe folder they leave readable is what
// tells. Folders are made on the fly because git does not keep empty ones.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { scanAll } = require('../src/main/scanner');

/** Scan a library of stock packages, from package name -> readable folders. */
async function scanStock(t, packages) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'msfsqv-stock-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, folders] of Object.entries(packages)) {
    for (const folder of ['', ...folders]) {
      fs.mkdirSync(path.join(root, 'StreamedPackages', name, 'content', 'SimObjects', folder), { recursive: true });
    }
  }
  return scanAll({ roots: [root] });
}

const slugs = (result) => result.aircraft.map((aircraft) => aircraft.key).sort();

test('a stock package with an airframe folder is an aircraft whatever its name', async (t) => {
  const result = await scanStock(t, { 'fs24-somestudio-zz900': ['Airplanes/zz900/common'] });
  assert.deepEqual(slugs(result), ['zz900']);
});

test('stock packages that name no aircraft and show no airframe stay out', async (t) => {
  const result = await scanStock(t, {
    'fs24-somestudio-harbour-city': [],
    'fs24-somestudio-simobjects-animals-bear': ['Animals/Bear/soundai'],
  });
  assert.deepEqual(slugs(result), []);
  assert.deepEqual(result.diagnostics.skippedStockPackages, []);
});

test('traffic and shared parts stay out even with an airframe folder', async (t) => {
  const result = await scanStock(t, {
    'fs24-somestudio-passiveaircraft-zz900': ['Airplanes/zz900_ai/soundai'],
    'fs24-somestudio-zz900-common': ['Airplanes/zz900_common/sound'],
  });
  assert.deepEqual(slugs(result), []);
  // Traffic says what it is; anything else left out is listed, so a wrong
  // call can be seen.
  assert.deepEqual(result.diagnostics.skippedStockPackages, ['fs24-somestudio-zz900-common']);
});

test('the Citation X is named from its type designator', async (t) => {
  const result = await scanStock(t, { 'fs24-msfsffx-c750': ['Airplanes/c750/common', 'Airplanes/ce750/sound'] });
  const [citation] = result.aircraft;
  assert.equal(result.aircraft.length, 1);
  assert.equal(citation.name, 'Cessna Citation X');
  assert.equal(citation.category, 'Business Jet');
  assert.equal(citation.developer, 'FlightFX');
});
