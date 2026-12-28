'use strict';

// Dev scripts start where a user would: past the welcome screen if there is
// one, with the first scan finished.

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Click through the welcome screen whenever it turns up, and wait for the
 * library behind it. The page also shows its loading screen before it knows
 * whether to welcome anyone, so neither screen alone says "past it".
 *
 * @param {Electron.BrowserWindow} win
 * @returns {Promise<boolean>} false if the library never appeared
 */
async function libraryReady(win, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = await win.webContents
      .executeJavaScript(`(() => {
        const start = document.querySelector('#welcome .welcome-start');
        if (start && !start.disabled) start.click();
        if (!document.querySelector('.titlebar')) return 'loading';
        return document.getElementById('welcome') || document.getElementById('splash') ? 'busy' : 'ready';
      })()`)
      .catch(() => 'loading');
    if (state === 'ready') return true;
    await wait(200);
  }
  return false;
}

module.exports = { libraryReady };
