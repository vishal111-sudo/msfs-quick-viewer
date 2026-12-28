'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { supportsMica, overlayFor } = require('../src/main/window-look');

test('Mica is asked for only where Windows can draw it', () => {
  assert.equal(supportsMica('win32', '10.0.22621'), true);
  assert.equal(supportsMica('win32', '10.0.26300'), true);
  assert.equal(supportsMica('win32', '10.0.22000'), false, 'the first Windows 11');
  assert.equal(supportsMica('win32', '10.0.19045'), false, 'Windows 10');
  assert.equal(supportsMica('linux', '6.8.0'), false);
});

test('the window buttons stay visible in both themes', () => {
  assert.notEqual(overlayFor(true, true).symbolColor, overlayFor(false, true).symbolColor);
});
