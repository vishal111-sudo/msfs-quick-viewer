'use strict';

// Names a person has set by hand for stock aircraft.
//
// A stock package's files are encrypted, so its name comes from the bundled
// catalog or from a search, and either can be wrong. A correction made in the
// app is the one thing that outranks both: the person looking at the
// aircraft knows what it is. Kept in its own file, so clearing the photo
// cache or a lookup cache never loses one.

const fsp = require('node:fs/promises');
const path = require('node:path');

const { CATEGORIES } = require('./parsers/taxonomy');

const VERSION = 1;
const MAX_TEXT = 120;

async function readAll(file) {
  try {
    const data = JSON.parse(await fsp.readFile(file, 'utf8'));
    return data.version === VERSION && data.entries && typeof data.entries === 'object' ? data.entries : {};
  } catch {
    return {};
  }
}

/** Every correction, as slug -> catalog-shaped entry. */
async function readCorrections(file) {
  return new Map(Object.entries(await readAll(file)));
}

const text = (value) => {
  const cleaned = String(value || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
  return cleaned || undefined;
};

/**
 * Only the fields the app uses, trimmed and checked, so the file never holds
 * anything a person did not mean to set. Null when there is no name.
 */
function cleanEntry(entry) {
  if (!entry) return null;
  const name = text(entry.name);
  if (!name) return null;
  return {
    name,
    manufacturer: text(entry.manufacturer),
    category: CATEGORIES.includes(entry.category) ? entry.category : undefined,
    wiki: text(entry.wiki),
    wikidata: /^Q\d+$/.test(String(entry.wikidata || '')) ? entry.wikidata : undefined,
    identifiedBy: 'hand',
  };
}

/**
 * Set or remove one correction.
 * @param {string} slug the stock package's aircraft slug
 * @param {object|null} entry null removes it, putting the catalog or search back
 * @returns {Promise<object|null>} what was stored
 */
async function saveCorrection(file, slug, entry) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(String(slug || ''))) throw new Error('not a stock aircraft');
  const entries = await readAll(file);
  const cleaned = cleanEntry(entry);
  if (cleaned) entries[slug] = { ...cleaned, at: new Date().toISOString() };
  else delete entries[slug];
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, JSON.stringify({ version: VERSION, entries }, null, 2));
  return cleaned;
}

module.exports = { readCorrections, saveCorrection, cleanEntry };
