'use strict';

// Which paints an aircraft really offers. A livery says what it needs
// (`required_tags`), the parts say what they are (`[Tags]`), and each preset
// lists its parts. These pin down that the three are read together, across
// packages, and that a paint is hidden only when nothing could ever offer it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { scanAll } = require('../src/main/scanner');

const MODEL = 'SimObjects/Airplanes/Thing';

const preset = (type, icao, parts) => ({
  'aircraft.cfg': `[GENERAL]\nicao_type_designator = "${icao}"\n[FLTSIM.0]\ntitle = "Thing ${type}"\nui_manufacturer = "Maker"\nui_type = "${type}"\n`,
  'attached_objects.cfg': parts.map((name, i) => `[SIM_ATTACHMENT.${i}]\nattachment_root = "${name}"\n`).join('\n'),
});
const partRoot = (name) => `SimObjects\\Airplanes\\Thing\\attachments\\studio\\${name}`;
const tagged = (...tags) => `[Tags]\n${tags.map((tag, i) => `tag.${i} = "${tag}"\n`).join('')}`;
const livery = (name, tags) => `[Selection]\nrequired_tags = "${tags}"\n[GENERAL]\nname = "${name}"\n`;

function presetFiles(folder, type, icao, parts) {
  const files = preset(type, icao, parts);
  return Object.fromEntries(
    Object.entries(files).map(([file, text]) => [`${MODEL}/presets/studio/${folder}/config/${file}`, text]),
  );
}

// The long variant comes first, as in the add-on that went wrong, so a paint
// that cannot be placed would fall to it.
const PRESETS = {
  ...presetFiles('Thing-1000', 'X350-1000', 'A35K', [partRoot('Exterior_Long')]),
  ...presetFiles('Thing-900', 'X350-900', 'A359', [partRoot('Exterior_Short')]),
};
const PARTS = {
  [`${MODEL}/attachments/studio/Exterior_Long/attachment.cfg`]: tagged('ext_long'),
  [`${MODEL}/attachments/studio/Exterior_Short/attachment.cfg`]: tagged('ext_short'),
};

/** Scan a throwaway library, from package name -> relative path -> text. */
async function liveriesByAircraft(t, packages) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'msfsqv-tags-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, files] of Object.entries(packages)) {
    const all = { 'manifest.json': JSON.stringify({ content_type: 'AIRCRAFT', title: name, creator: 'Studio' }), ...files };
    for (const [file, text] of Object.entries(all)) {
      const target = path.join(root, 'Community', name, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, text);
    }
  }
  const { aircraft } = await scanAll({ roots: [root] });
  return Object.fromEntries(aircraft.map((entry) => [entry.icaoType, entry.liveries.map((paint) => paint.name).sort()]));
}

test('an aircraft’s own paint goes to the variant whose parts carry its tag', async (t) => {
  const found = await liveriesByAircraft(t, {
    'studio-aircraft-thing': {
      ...PRESETS,
      ...PARTS,
      [`${MODEL}/liveries/studio/a/livery.cfg`]: livery('House Short', 'ext_short'),
      [`${MODEL}/liveries/studio/b/livery.cfg`]: livery('House Long', 'EXT_LONG'),
    },
  });
  assert.deepEqual(found, { A35K: ['House Long'], A359: ['House Short'] });
});

test('a livery pack’s paint goes to the variant whose parts carry its tag', async (t) => {
  const found = await liveriesByAircraft(t, {
    'studio-aircraft-thing': { ...PRESETS, ...PARTS },
    'painter-pack': { [`${MODEL}/liveries/painter/a/livery.cfg`]: livery('Pack Short', 'ext_short') },
  });
  assert.deepEqual(found, { A35K: [], A359: ['Pack Short'] });
});

test('tags are found on parts kept in another package and on parts of parts', async (t) => {
  const found = await liveriesByAircraft(t, {
    'studio-aircraft-thing': {
      ...PRESETS,
      [`${MODEL}/liveries/studio/a/livery.cfg`]: livery('Short GE', 'ext_short,engine_ge'),
    },
    'studio-aircraft-thing-common': {
      ...PARTS,
      [`${MODEL}/attachments/studio/Exterior_Short/config/attached_objects.cfg`]: `[SIM_ATTACHMENT.0]\nattachment_root = "${partRoot('Engine').replace(/\\/g, '/')}"\n`,
      [`${MODEL}/attachments/studio/Engine/attachment.cfg`]: tagged('engine_ge'),
    },
  });
  assert.deepEqual(found, { A35K: [], A359: ['Short GE'] });
});

test('a paint needing a tag no part has is not listed', async (t) => {
  // Shared texture folders carry a dummy tag so the sim never offers them.
  const found = await liveriesByAircraft(t, {
    'studio-aircraft-thing': {
      ...PRESETS,
      ...PARTS,
      [`${MODEL}/liveries/studio/common/livery.cfg`]: livery('Own Template', 'zzz'),
    },
    'painter-pack': {
      [`${MODEL}/liveries/painter/common/livery.cfg`]: livery('Pack Template', 'ext_short,zzz'),
      [`${MODEL}/liveries/painter/a/livery.cfg`]: livery('Pack Short', 'ext_short'),
    },
  });
  assert.deepEqual(found, { A35K: [], A359: ['Pack Short'] });
});

test('a paint stays listed when some of the aircraft’s parts cannot be read', async (t) => {
  const found = await liveriesByAircraft(t, {
    'studio-aircraft-thing': {
      ...PRESETS,
      [`${MODEL}/attachments/studio/Exterior_Long/attachment.cfg`]: tagged('ext_long'),
      [`${MODEL}/liveries/studio/a/livery.cfg`]: livery('Unknown Fit', 'ext_other'),
    },
  });
  assert.deepEqual([...found.A35K, ...found.A359], ['Unknown Fit']);
});

test('a folder without a livery.cfg is shared files, not a livery', async (t) => {
  const found = await liveriesByAircraft(t, {
    'studio-aircraft-thing': {
      ...PRESETS,
      ...PARTS,
      [`${MODEL}/liveries/studio/a/livery.cfg`]: livery('House Short', 'ext_short'),
      [`${MODEL}/liveries/studio/Common cabin/SEATS.PNG.KTX2`]: '',
    },
  });
  assert.deepEqual(found, { A35K: [], A359: ['House Short'] });
});
