'use strict';

// Modular (MSFS 2024 style) aircraft keep their facts on attachments rather
// than on the model: the ICAO fields on a fuselage part, the engines on an
// exterior one. These pin down what is read from there and when it is
// believed for every aircraft in the folder.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { scanPackage } = require('../src/main/parsers/package');

const SPEC = { source: 'Community', label: 'Community' };

/** A package holding one airframe folder, from a map of relative path -> text. */
function makeAircraft(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'msfsqv-modular-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'studio-aircraft-thing');
  const model = path.join(dir, 'SimObjects', 'Airplanes', 'Thing');
  fs.mkdirSync(model, { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ content_type: 'AIRCRAFT', title: 'Thing', creator: 'Studio' }));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(model, file)), { recursive: true });
    fs.writeFileSync(path.join(model, file), text);
  }
  return dir;
}

const preset = (type) => `[VERSION]\nmajor = 1\n[FLTSIM.0]\ntitle = "Thing ${type}"\nui_manufacturer = "Maker"\nui_type = "${type}"\n`;
const part = (designator) => `[GENERAL]\nicao_type_designator = "${designator}"\n`;
const engines = (code, count) =>
  `[GENERALENGINEDATA]\nengine_type = ${code} ; 0=Piston, 1=Jet, 5=Turboprop\n${Array.from({ length: count }, (_, i) => `Engine.${i} = -5, ${i}, 0\n`).join('')}`;

const TWO_PRESETS = {
  'presets/studio/One/config/aircraft.cfg': preset('Model 100'),
  'presets/studio/Two/config/aircraft.cfg': preset('Model 200'),
};

async function facts(t, files) {
  const pkg = await scanPackage(makeAircraft(t, files), SPEC);
  assert.ok(pkg && pkg.airframes.length === 1, 'the package scans as one airframe');
  return pkg.airframes[0].facts;
}

test('a type every part agrees on holds for each aircraft in the folder', async (t) => {
  const found = await facts(t, {
    ...TWO_PRESETS,
    'attachments/studio/Fuselage_A/config/aircraft.cfg': part('B738'),
    'attachments/studio/Fuselage_B/config/aircraft.cfg': part('B738'),
  });
  assert.equal(found.shared.icaoType, 'B738');
});

test('parts that state different types settle nothing for the folder', async (t) => {
  const found = await facts(t, {
    ...TWO_PRESETS,
    'attachments/studio/Fuselage_A/config/aircraft.cfg': part('A319'),
    'attachments/studio/Fuselage_B/config/aircraft.cfg': part('A321'),
  });
  assert.equal(found.shared.icaoType, undefined);
});

test('engines are read from the flight model when no ICAO field states them', async (t) => {
  const found = await facts(t, {
    ...TWO_PRESETS,
    'attachments/studio/Exterior_A/config/engines.cfg': engines(1, 2),
    'attachments/studio/Exterior_B/config/engines.cfg': engines(1, 2),
  });
  assert.equal(found.engineType, 'Jet');
  assert.equal(found.engineCount, 2);
});

test('the sim’s engine codes map to the right kinds', async (t) => {
  for (const [code, kind] of [[0, 'Piston'], [5, 'Turboprop'], [3, 'Turbine']]) {
    const found = await facts(t, { ...TWO_PRESETS, 'common/config/engines.cfg': engines(code, 1) });
    assert.equal(found.engineType, kind, `code ${code}`);
    assert.equal(found.engineCount, 1);
  }
});

test('exteriors with different engines settle nothing', async (t) => {
  const found = await facts(t, {
    ...TWO_PRESETS,
    'attachments/studio/Exterior_A/config/engines.cfg': engines(1, 2),
    'attachments/studio/Exterior_B/config/engines.cfg': engines(5, 2),
  });
  assert.equal(found.engineType, undefined);
});

test('a stated ICAO engine type is never overridden by the flight model', async (t) => {
  const found = await facts(t, {
    ...TWO_PRESETS,
    'common/config/aircraft.cfg': '[GENERAL]\nicao_engine_type = "Turboprop/Turboshaft"\nicao_engine_count = 1\n',
    'common/config/engines.cfg': engines(1, 2),
  });
  assert.equal(found.engineType, 'Turboprop/Turboshaft');
  assert.equal(found.engineCount, 1);
});
