'use strict';

// What makes the window look like part of Windows: the Mica backdrop, the
// caption buttons and the accent colour.

const TITLE_BAR_HEIGHT = 48;

/** Mica as a window setting arrived with Windows 11 22H2, build 22621. */
function supportsMica(platform, release) {
  return platform === 'win32' && Number(String(release).split('.')[2]) >= 22621;
}

/** The minimise, maximise and close buttons, drawn by Windows over our title bar. */
function overlayFor(dark, mica) {
  const ground = dark ? '#202020' : '#f3f3f3';
  return { color: mica ? '#00000000' : ground, symbolColor: dark ? '#ffffff' : '#1a1a1a', height: TITLE_BAR_HEIGHT };
}

module.exports = { supportsMica, overlayFor };
