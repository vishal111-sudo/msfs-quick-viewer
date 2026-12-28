'use strict';

// Yoke or stick: which of the sources answers, and in what order. A wrong
// answer sends someone to fetch the wrong hardware, so Unknown beats a guess.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { controlFromText, controlsFor, readControlChoices, saveControlChoice } = require('../src/main/controls');
const { BY_TYPE, BY_STOCK, KINDS } = require('../src/main/data/controls');
const { CATALOG } = require('../src/main/data/aircraft-catalog');
const { scanAll } = require('../src/main/scanner');

const answer = (aircraft, extra = {}) => controlsFor({ category: 'Other', ...aircraft }, extra);

test('files that name a sidestick or control stick mean a stick', () => {
  assert.equal(controlFromText('<Anim>N_FC_SIDESTICK_CAPT_PITCH</Anim>'), 'sidestick');
  assert.equal(controlFromText('<Node>Side_Stick_Roll</Node>'), 'sidestick');
  assert.equal(controlFromText('<NODE_ID>ControlStick</NODE_ID>'), 'stick');
});

test('the sim’s own template names say nothing about the control', () => {
  // FlyingIron's Spitfire has a stick, yet uses the sim's "yoke" templates.
  assert.equal(controlFromText('ASOBO_Handling_Yoke_Hider_Template (O:XMLVAR_YokeHidden1) HANDLING_Yoke_Lever_StickLR'), null);
  assert.equal(controlFromText('XMLVAR_YokeHidden1 ControlStick HANDLING_Yoke_Hider_1'), 'stick');
});

test('a yoke of the aircraft’s own means a yoke, other sticks do not count', () => {
  assert.equal(controlFromText('VC_Capt_Yoke_Move'), 'yoke');
  assert.equal(controlFromText('OilInspectionStickAnim yoke_pilot'), 'yoke');
  assert.equal(controlFromText('NODE_ID_JOYSTICK STICK_SHAKER sticking_velocity'), null);
  assert.equal(controlFromText('<!-- replaces the yoke -->'), null);
});

test('the type designator answers for an add-on', () => {
  assert.deepEqual(answer({ icaoType: 'B738' }), { control: 'yoke', controlSource: 'type' });
  assert.deepEqual(answer({ icaoType: 'A359' }), { control: 'sidestick', controlSource: 'type' });
});

test('an unlisted type falls to its files, then to a model that is a designator', () => {
  assert.deepEqual(answer({ model: 'Thing 9' }, { fromFiles: 'yoke' }), { control: 'yoke', controlSource: 'files' });
  assert.deepEqual(answer({ model: 'MD-11F' }), { control: 'yoke', controlSource: 'type' });
  assert.deepEqual(answer({ model: 'Thing 9' }), { control: 'unknown', controlSource: undefined });
});

test('a stock aircraft is looked up by its package name, special editions included', () => {
  assert.equal(answer({ sealed: true, stockSlug: 'c172sp-as1000' }).control, 'yoke');
  assert.equal(answer({ sealed: true, stockSlug: 'p51d-reno-voodoo-passive' }).control, 'stick');
  assert.equal(answer({ sealed: true, stockSlug: 'e550' }).control, 'sidestick', 'a slug that is a designator');
  assert.equal(answer({ sealed: true, stockSlug: 'never-heard-of-it' }).control, 'unknown');
});

test('any helicopter has a cyclic', () => {
  assert.deepEqual(answer({ category: 'Helicopter', sealed: true, stockSlug: 'new-one' }), { control: 'cyclic', controlSource: 'category' });
});

test('a choice made by hand outranks everything', () => {
  assert.deepEqual(answer({ icaoType: 'B738' }, { chosen: 'stick' }), { control: 'stick', controlSource: 'hand' });
});

test('the lists hold only known kinds, and stock entries that exist', () => {
  for (const [key, kind] of [...Object.entries(BY_TYPE), ...Object.entries(BY_STOCK)]) assert.ok(KINDS.includes(kind), `${key}: ${kind}`);
  for (const key of Object.keys(BY_TYPE)) assert.match(key, /^[A-Z][A-Z0-9]{1,3}$/);
  for (const key of Object.keys(BY_STOCK)) {
    assert.ok(Object.keys(CATALOG).some((slug) => slug === key || slug.startsWith(`${key}-`)), `${key} is not a stock aircraft`);
  }
});

test('a choice is stored, read back and removed; nonsense is refused', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msfsqv-controls-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'choices.json');
  await saveControlChoice(file, 'sim:thing::B738', 'stick');
  assert.equal((await readControlChoices(file)).get('sim:thing::B738'), 'stick');
  await assert.rejects(saveControlChoice(file, 'sim:thing::B738', 'steering wheel'));
  await saveControlChoice(file, 'sim:thing::B738', null);
  assert.equal((await readControlChoices(file)).size, 0);
});

test('a scan reads an unlisted add-on’s files, parts in another package included', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'msfsqv-controls-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (file, text) => {
    const target = path.join(root, 'Community', file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  };
  for (const name of ['studio-aircraft-thing', 'studio-aircraft-thing-common', 'painter-pack']) {
    put(`${name}/manifest.json`, JSON.stringify({ content_type: name === 'painter-pack' ? 'LIVERY' : 'AIRCRAFT', title: name, creator: 'Studio' }));
  }
  const model = 'SimObjects/Airplanes/Thing';
  put(`studio-aircraft-thing/${model}/presets/studio/One/config/aircraft.cfg`, '[FLTSIM.0]\ntitle = "Thing"\nui_manufacturer = "Maker"\nui_type = "Thing 9"\n');
  put(`studio-aircraft-thing-common/${model}/attachments/studio/Cockpit/model/cockpit.xml`, '<Node>SIDESTICK_CAPT</Node>');
  put(`painter-pack/${model}/liveries/p/a/livery.cfg`, '[GENERAL]\nname = "Paint"\n');
  put(`painter-pack/${model}/liveries/p/a/model.x/extra.xml`, '<Node>MY_YOKE</Node>');

  const scan = async (options) => (await scanAll({ roots: [root], ...options })).aircraft.find((a) => /Thing 9/.test(a.name));
  const found = await scan();
  assert.equal(found.control, 'sidestick');
  assert.equal(found.controlSource, 'files');
  const chosen = await scan({ controlChoices: new Map([[found.controlKey, 'yoke']]) });
  assert.equal(chosen.control, 'yoke');
});
