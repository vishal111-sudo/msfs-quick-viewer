'use strict';

// What powers a stock aircraft.
//
// A stock package is encrypted, so nothing on disk says. Two sources are
// used, in this order, and neither is a guess:
//
//   1. Wikidata's "powered by" statement for the aircraft's article, where
//      one exists. Measured on the catalog, about one aircraft in six has
//      one. The aircraft's description is deliberately not read for this:
//      that was tried and called piston helicopters turbine.
//   2. The aircraft's category, where the category is itself a statement
//      about the engine: a Piston aircraft has a piston engine.
//
// Everything else stays Unknown.

const fsp = require('node:fs/promises');
const path = require('node:path');

const API = 'https://www.wikidata.org/w/api.php';
const USER_AGENT = `MSFS-Quick-Viewer/${require('../../package.json').version} (https://github.com/vishal111-sudo/msfs-quick-viewer)`;
const P_POWERED_BY = 'P516';
const P_QUANTITY = 'P1114';
const CACHE_VERSION = 1;
const RETRY_MISS_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
const BATCH = 50;
const MAX_ATTEMPTS = 4;

/** Categories that say what the engine is. The rest say nothing about it. */
const ENGINE_BY_CATEGORY = { Piston: 'Piston', Turboprop: 'Turboprop', Glider: 'None', 'Business Jet': 'Jet' };

function engineFromCategory(category) {
  return ENGINE_BY_CATEGORY[category] || null;
}

/** The kind of engine a Wikidata engine entry describes, or null. */
function engineKind(text) {
  const value = String(text || '').toLowerCase();
  if (/turboprop/.test(value)) return 'Turboprop';
  if (/turboshaft/.test(value)) return 'Turbine';
  if (/turbofan|turbojet|jet engine/.test(value)) return 'Jet';
  if (/piston|reciprocating|radial engine|flat engine|inline engine|otto engine/.test(value)) return 'Piston';
  if (/electric motor/.test(value)) return 'Electric';
  return null;
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function defaultFetchJson(params) {
  const url = `${API}?${new URLSearchParams({ format: 'json', ...params })}`;
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(10000) });
    if (response.ok) return response.json();
    const busy = response.status === 429 || response.status >= 500;
    if (!busy || attempt === MAX_ATTEMPTS - 1) throw new Error(`HTTP ${response.status}`);
    await delay(1500 * (attempt + 1));
  }
}

const chunks = (list) => Array.from({ length: Math.ceil(list.length / BATCH) }, (_, i) => list.slice(i * BATCH, i * BATCH + BATCH));
const textOf = (entity) => `${(entity.labels && entity.labels.en && entity.labels.en.value) || ''} ${(entity.descriptions && entity.descriptions.en && entity.descriptions.en.value) || ''}`;

/**
 * Engine facts for one aircraft's "powered by" statements.
 * An aircraft offered with engines of different kinds settles nothing.
 * @param {object[]} statements Wikidata claims
 * @param {Map<string, string>} engineText engine id -> its label and description
 */
function factsFrom(statements, engineText) {
  const kinds = new Set();
  const counts = new Set();
  for (const statement of statements) {
    const value = statement.mainsnak && statement.mainsnak.datavalue && statement.mainsnak.datavalue.value;
    if (!value || !value.id) continue;
    kinds.add(engineKind(engineText.get(value.id)));
    const quantity = ((statement.qualifiers || {})[P_QUANTITY] || [])[0];
    counts.add(quantity && quantity.datavalue ? Math.abs(Number(quantity.datavalue.value.amount)) : null);
  }
  if (kinds.size !== 1 || kinds.has(null)) return null;
  const [engineType] = kinds;
  const [engineCount] = counts;
  return counts.size === 1 && engineCount ? { engineType, engineCount } : { engineType };
}

async function readCache(file) {
  try {
    const cache = JSON.parse(await fsp.readFile(file, 'utf8'));
    return cache.version === CACHE_VERSION && cache.titles ? cache.titles : {};
  } catch {
    return {};
  }
}

/**
 * Look up what powers the aircraft with these Wikipedia article titles.
 * A handful of requests however many titles there are.
 *
 * @returns {Promise<Map<string, {engineType: string, engineCount?: number}>>}
 */
async function enginesFor(titles, { cacheFile, online = true, fetchJson = defaultFetchJson, now = Date.now() } = {}) {
  const cached = cacheFile ? await readCache(cacheFile) : {};
  const fresh = (entry) => entry && (entry.facts || now - entry.at < RETRY_MISS_AFTER_MS);
  const todo = online ? [...new Set(titles)].filter((title) => title && !fresh(cached[title])) : [];

  if (todo.length) {
    try {
      const statements = new Map();
      for (const group of chunks(todo)) {
        const result = await fetchJson({ action: 'wbgetentities', sites: 'enwiki', titles: group.join('|'), props: 'claims|sitelinks', sitefilter: 'enwiki' });
        for (const entity of Object.values(result.entities || {})) {
          const title = entity.sitelinks && entity.sitelinks.enwiki && entity.sitelinks.enwiki.title;
          if (title) statements.set(title, (entity.claims || {})[P_POWERED_BY] || []);
        }
      }
      const engineIds = [...new Set([...statements.values()].flat().map((s) => s.mainsnak && s.mainsnak.datavalue && s.mainsnak.datavalue.value && s.mainsnak.datavalue.value.id).filter(Boolean))];
      const engineText = new Map();
      for (const group of chunks(engineIds)) {
        const result = await fetchJson({ action: 'wbgetentities', ids: group.join('|'), props: 'labels|descriptions', languages: 'en' });
        for (const [id, entity] of Object.entries(result.entities || {})) engineText.set(id, textOf(entity));
      }
      // Only once every request has answered: a failure part-way must not
      // record aircraft as having no engine data.
      for (const title of todo) {
        const found = statements.get(title);
        cached[title] = { facts: found && found.length ? factsFrom(found, engineText) : null, at: now };
      }
      if (cacheFile) {
        await fsp.mkdir(path.dirname(cacheFile), { recursive: true });
        await fsp.writeFile(cacheFile, JSON.stringify({ version: CACHE_VERSION, titles: cached }));
      }
    } catch {
      // Offline or throttled: nothing recorded, tried again next scan.
    }
  }

  const found = new Map();
  for (const title of titles) if (cached[title] && cached[title].facts) found.set(title, cached[title].facts);
  return found;
}

/** Everything found so far, without going online. */
async function readEngines(cacheFile) {
  const found = new Map();
  for (const [title, entry] of Object.entries(await readCache(cacheFile))) if (entry && entry.facts) found.set(title, entry.facts);
  return found;
}

module.exports = { enginesFor, readEngines, engineFromCategory, engineKind, factsFrom };
