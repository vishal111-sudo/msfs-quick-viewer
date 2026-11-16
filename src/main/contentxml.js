'use strict';

const fsp = require('node:fs/promises');
const path = require('node:path');

// Content.xml records the enable/disable state the user set in the sim's
// Content Manager. Entries look like:
//   <Package name="communityfs20-a2a-aircraft-pa24" active="Activated"/>
//   <Package name="fs24-asobo-aircraft-c172" active="UserDisabled"/>
// Community folders get a "community" prefix and sometimes a sim prefix
// (fs20-/fs24-) that the folder on disk does not have, so lookups try a few
// spellings of the same package.
//
// Where the file lives changed. MSFS 2020 keeps one beside UserCfg.opt.
// MSFS 2024 keeps one per signed-in profile, in a folder beside UserCfg.opt
// named after the account, and stops updating the old one: on the machine
// this was found on, the old file was fifteen months stale and listed a
// third fewer packages. So every candidate is found and the newest is read.

const PACKAGE_TAG = /<Package\s+([^>]*?)\/?>/gi;
const ATTR = /(\w+)\s*=\s*"([^"]*)"/g;

function variants(name) {
  const lower = name.toLowerCase();
  const out = new Set([lower]);
  const stripped = lower.replace(/^community/, '');
  out.add(stripped);
  out.add(stripped.replace(/^fs2[04]-/, ''));
  out.add(lower.replace(/^fs2[04]-/, ''));
  return out;
}

/**
 * Parse Content.xml into a lookup of package folder name -> state.
 * @returns {Promise<Map<string, 'enabled'|'disabled'>>}
 */
/**
 * The most recently written Content.xml: the one beside UserCfg.opt, or one
 * in a profile folder directly under it. The folder's name is an account
 * name, so it is used to find the file and never kept or shown.
 * @returns {Promise<string|null>}
 */
async function findContentXml(appDataDir) {
  const candidates = [path.join(appDataDir, 'Content.xml')];
  try {
    for (const entry of await fsp.readdir(appDataDir, { withFileTypes: true })) {
      if (entry.isDirectory()) candidates.push(path.join(appDataDir, entry.name, 'Content.xml'));
    }
  } catch {
    return null;
  }
  let newest = null;
  for (const file of candidates) {
    try {
      const { mtimeMs } = await fsp.stat(file);
      if (!newest || mtimeMs > newest.mtimeMs) newest = { file, mtimeMs };
    } catch {
      // not there: most folders are not profiles
    }
  }
  return newest ? newest.file : null;
}

async function readContentState(appDataDir) {
  const states = new Map();
  // A folder added by hand with no sim profile behind it: without this guard
  // `path.join('', 'Content.xml')` reads whatever is in the working directory.
  if (!appDataDir) return states;
  let text;
  try {
    const file = await findContentXml(appDataDir);
    if (!file) return states;
    text = await fsp.readFile(file, 'utf8');
  } catch {
    return states;
  }

  let tag;
  PACKAGE_TAG.lastIndex = 0;
  while ((tag = PACKAGE_TAG.exec(text)) !== null) {
    const attrs = {};
    let attr;
    ATTR.lastIndex = 0;
    while ((attr = ATTR.exec(tag[1])) !== null) attrs[attr[1].toLowerCase()] = attr[2];
    if (!attrs.name) continue;

    const state = /disabled/i.test(attrs.active || '') ? 'disabled' : 'enabled';
    for (const key of variants(attrs.name)) {
      // An explicit disable beats an enable from a differently-prefixed alias.
      if (states.get(key) === 'disabled') continue;
      states.set(key, state);
    }
  }
  return states;
}

/** Look up a package folder name, trying the same prefix variants. */
function stateFor(states, folderName) {
  for (const key of variants(folderName)) {
    const found = states.get(key);
    if (found) return found;
  }
  return 'unknown';
}

module.exports = { readContentState, stateFor };
