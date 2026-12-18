'use strict';

// Naming stock aircraft the catalog does not know.
//
// A stock package is encrypted, so its folder name is the only fact on disk:
// `l39-reno-athena`. The catalog (data/aircraft-catalog.js) covers the ones
// that existed when it was written. Anything newer is looked up on Wikidata,
// so a sim update's new aircraft get a proper name, maker and category
// without a new version of this app.
//
// A search is not a fact. Measured against 148 stock aircraft, a plain search
// was wrong one time in seven, and confidently so ("spirit-of-st-louis" gave
// the B-2 Spirit). So:
//   - the catalog always wins; this only fills what it lacks;
//   - a match must pass the checks in `accept`, which reject most wrong ones;
//   - whatever is accepted is marked `identifiedBy: 'search'`, shown as such
//     in the app, and listed in Settings, so it is never passed off as known.
//
// Results are kept on disk, so each name is looked up once.

const fsp = require('node:fs/promises');
const path = require('node:path');

const API = 'https://www.wikidata.org/w/api.php';
const USER_AGENT = `MSFS-Quick-Viewer/${require('../../package.json').version} (https://github.com/vishal111-sudo/msfs-quick-viewer)`;

// Only entries that are an aircraft type: family, model, or plain "aircraft".
const AIRCRAFT_ONLY = 'haswbstatement:P31=Q15056993|P31=Q15056995|P31=Q11436';
const P_INSTANCE = 'P31';
const P_SUBCLASS = 'P279';
const P_USE = 'P366';
const P_MANUFACTURER = 'P176';
const P_FIRST_FLIGHT = 'P606';

const CACHE_VERSION = 1;
/** A name nothing was found for is tried again after this long. */
const RETRY_MISS_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8000;
const CONCURRENCY = 2;
/** Search results considered per query. */
const CANDIDATES = 3;
const MAX_ATTEMPTS = 4;

/** Lower case, no accents, letters and digits only: "Mü-2" -> "mu2". */
function squash(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** "tbm930" -> "tbm 930": designations are indexed with the gap. */
function splitDesignation(token) {
  return token.replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2');
}

function prettify(tokens) {
  return tokens.map((word) => (/\d/.test(word) ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1))).join(' ');
}

/**
 * Whether a search result may be believed for the words that found it.
 *
 * - Every word carrying a digit is a model designation, and must appear in
 *   the entry's own names: "c400" finding the Boeing 747-400 fails here.
 * - If words had to be dropped to get a result, what is left must still hold
 *   a designation. "spirit of st louis" cut down to "spirit" proves nothing;
 *   "l39 reno athena" cut down to "l39" still names an aircraft.
 * - A single bare word with no designation must be the entry's whole name or
 *   one of its aliases, not merely a word in it.
 */
function accept(tokens, usedCount, names) {
  const used = tokens.slice(0, usedCount);
  const squashedNames = names.map(squash);
  const haystack = squashedNames.join(' ');
  const designations = used.filter((token) => /\d/.test(token));

  if (!designations.every((token) => haystack.includes(squash(token)))) return false;
  if (usedCount < tokens.length && !designations.length) return false;
  if (!designations.length && used.length === 1) return squashedNames.includes(squash(used[0]));
  return used.every((token) => haystack.includes(squash(token)));
}

/** The app's category for an entry, from what Wikidata calls it. */
function categoryFor({ classes, description, firstFlight }) {
  const text = [...classes, description].join(' ').toLowerCase();
  const has = (pattern) => pattern.test(text);
  if (has(/helicopter|rotorcraft|autogyro|gyrocopter/)) return 'Helicopter';
  if (has(/glider|sailplane/)) return 'Glider';
  if (has(/ultralight|microlight|powered parachute|paramotor|light-sport/)) return 'Ultralight';
  if (has(/business jet|bizjet/)) return 'Business Jet';
  if (has(/fighter|bomber|attack aircraft|combat|military|trainer|warplane/)) return 'Military';
  if (has(/airliner/)) return 'Airliner';
  if (has(/cargo aircraft|freighter|airlifter/)) return 'Cargo';
  if (firstFlight && firstFlight < 1946) return 'Vintage';
  if (has(/turboprop/)) return 'Turboprop';
  return undefined;
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** One request, waiting and retrying when the service asks for a pause. */
async function defaultFetchJson(params) {
  const url = `${API}?${new URLSearchParams({ format: 'json', ...params })}`;
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (response.ok) return response.json();
    const busy = response.status === 429 || response.status >= 500;
    if (!busy || attempt === MAX_ATTEMPTS - 1) throw new Error(`HTTP ${response.status}`);
    const asked = Number(response.headers.get('retry-after'));
    await delay(Number.isFinite(asked) && asked > 0 ? Math.min(asked * 1000, 5000) : 1200 * (attempt + 1));
  }
}

const itemIds = (claims, property) =>
  ((claims || {})[property] || []).map((claim) => claim.mainsnak && claim.mainsnak.datavalue && claim.mainsnak.datavalue.value && claim.mainsnak.datavalue.value.id).filter(Boolean);

/**
 * Look one folder name up.
 * @returns {Promise<object|null>} a catalog-shaped entry, or null for no
 *   believable match. Throws on a network failure, so nothing is cached.
 */
async function identifyOne(slug, fetchJson, searched) {
  const tokens = slug.split('-').filter(Boolean);

  for (let count = tokens.length; count >= 1; count -= 1) {
    const words = tokens.slice(0, count);
    for (const query of new Set([words.join(' '), words.map(splitDesignation).join(' ')])) {
      // Too short to mean anything, unless it is a designation ("t6").
      if (squash(query).length < 3 && !/\d/.test(query)) continue;
      // Many names share a start ("l39 reno ..."), so each query runs once.
      if (!searched.has(query)) {
        searched.set(
          query,
          // The first few results, read in one request. The best-ranked one
          // is often a neighbour ("t6" ranks a Soviet glider above the Texan).
          fetchJson({ action: 'query', list: 'search', srsearch: `${query} ${AIRCRAFT_ONLY}`, srlimit: String(CANDIDATES) }).then(async (result) => {
            const ids = ((result.query && result.query.search) || []).map((hit) => hit.title);
            if (!ids.length) return [];
            const got = (await fetchJson({ action: 'wbgetentities', ids: ids.join('|'), props: 'labels|aliases|descriptions|claims|sitelinks', languages: 'en', sitefilter: 'enwiki' })).entities || {};
            return ids.map((id) => got[id]).filter((entity) => entity && entity.labels && entity.labels.en);
          }),
        );
      }
      const namesOf = (candidate) => [candidate.labels.en.value, ...((candidate.aliases || {}).en || []).map((alias) => alias.value)];
      const entity = (await searched.get(query)).find((candidate) => accept(tokens, count, namesOf(candidate)));
      if (!entity) continue;
      return { ...(await describe(entity, tokens.slice(count), fetchJson)), identifiedBy: 'search' };
    }
  }
  return null;
}

/**
 * A catalog-shaped entry for one Wikidata item.
 * @param {string[]} extra words the folder adds after the aircraft's name
 */
async function describe(entity, extra, fetchJson) {
  const { id } = entity;
  const label = entity.labels.en.value;

  const claims = entity.claims || {};
  const classIds = [...itemIds(claims, P_INSTANCE), ...itemIds(claims, P_SUBCLASS), ...itemIds(claims, P_USE)];
  const makerIds = itemIds(claims, P_MANUFACTURER).slice(0, 1);
  const related = [...new Set([...classIds, ...makerIds])].slice(0, 40);
  const names = related.length
    ? (await fetchJson({ action: 'wbgetentities', ids: related.join('|'), props: 'labels', languages: 'en' })).entities || {}
    : {};
  const nameOf = (entityId) => (names[entityId] && names[entityId].labels && names[entityId].labels.en ? names[entityId].labels.en.value : '');

  const flight = ((claims[P_FIRST_FLIGHT] || [])[0] || {}).mainsnak;
  const year = flight && flight.datavalue ? Number(/^[+-](\d{4})/.exec(flight.datavalue.value.time || '')?.[1]) : NaN;
  const description = (entity.descriptions && entity.descriptions.en && entity.descriptions.en.value) || '';
  const maker = makerIds.length ? nameOf(makerIds[0]) : '';

  return {
    // The paint or edition the folder names after the aircraft itself.
    name: extra.length ? `${label} (${prettify(extra)})` : label,
    // Only when the name already leads with it: Wikidata's maker is often
    // today's owner of the design, which would read oddly in front.
    manufacturer: maker && squash(label).startsWith(squash(maker.split(' ')[0])) ? maker : undefined,
    category: categoryFor({ classes: classIds.map(nameOf), description, firstFlight: Number.isFinite(year) ? year : null }),
    wiki: (entity.sitelinks && entity.sitelinks.enwiki && entity.sitelinks.enwiki.title) || undefined,
    wikidata: id,
    matched: label,
  };
}

/** How many choices a person is offered for a typed search. */
const CHOICES = 6;

/**
 * Aircraft types matching what a person typed, for them to choose from. No
 * checks: the person is the check.
 * @returns {Promise<{ id: string, label: string, description: string }[]>}
 */
async function searchAircraft(query, fetchJson = defaultFetchJson) {
  const text = String(query || '').trim().slice(0, 100);
  if (!text) return [];
  const result = await fetchJson({ action: 'query', list: 'search', srsearch: `${text} ${AIRCRAFT_ONLY}`, srlimit: String(CHOICES) });
  const ids = ((result.query && result.query.search) || []).map((hit) => hit.title).filter((id) => /^Q\d+$/.test(id));
  if (!ids.length) return [];
  const got = (await fetchJson({ action: 'wbgetentities', ids: ids.join('|'), props: 'labels|descriptions', languages: 'en' })).entities || {};
  return ids
    .map((id) => got[id])
    .filter((entity) => entity && entity.labels && entity.labels.en)
    .map((entity) => ({
      id: entity.id,
      label: entity.labels.en.value,
      description: (entity.descriptions && entity.descriptions.en && entity.descriptions.en.value) || '',
    }));
}

/** The entry for an item a person chose. Null for an id that is not one. */
async function entryForItem(id, fetchJson = defaultFetchJson) {
  if (!/^Q\d+$/.test(String(id))) return null;
  const got = await fetchJson({ action: 'wbgetentities', ids: id, props: 'labels|aliases|descriptions|claims|sitelinks', languages: 'en', sitefilter: 'enwiki' });
  const entity = got.entities && got.entities[id];
  if (!entity || !entity.labels || !entity.labels.en) return null;
  return describe(entity, [], fetchJson);
}

async function readCache(file) {
  try {
    const cache = JSON.parse(await fsp.readFile(file, 'utf8'));
    return cache.version === CACHE_VERSION && cache.entries ? cache.entries : {};
  } catch {
    return {};
  }
}

/**
 * Identify folder names the catalog lacks.
 *
 * @param {string[]} slugs
 * @param {object} options
 * @param {string} options.cacheFile where results are kept between runs
 * @param {boolean} [options.online] false uses only what is already cached
 * @param {number} [options.budgetMs] stop starting lookups after this long;
 *   the rest are done on a later scan
 * @param {Function} [options.fetchJson] for tests
 * @returns {Promise<Map<string, object>>} slug -> entry, for those identified
 */
async function identifySlugs(slugs, { cacheFile, online = true, budgetMs = 12000, fetchJson = defaultFetchJson, now = Date.now() } = {}) {
  const entries = cacheFile ? await readCache(cacheFile) : {};
  const fresh = (cached) => cached && (cached.entry || now - cached.at < RETRY_MISS_AFTER_MS);
  const todo = online ? [...new Set(slugs)].filter((slug) => !fresh(entries[slug])) : [];

  const startedAt = Date.now();
  const searched = new Map();
  let changed = false;
  let next = 0;
  async function worker() {
    while (next < todo.length && Date.now() - startedAt < budgetMs) {
      const slug = todo[next];
      next += 1;
      try {
        entries[slug] = { entry: await identifyOne(slug, fetchJson, searched), at: now };
        changed = true;
      } catch {
        // Offline or rate-limited: leave it for next time rather than record
        // a miss that was never really looked for.
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, todo.length) }, worker));

  if (changed && cacheFile) {
    try {
      await fsp.mkdir(path.dirname(cacheFile), { recursive: true });
      await fsp.writeFile(cacheFile, JSON.stringify({ version: CACHE_VERSION, entries }));
    } catch {
      // A cache that cannot be written only costs a repeat lookup.
    }
  }

  const found = new Map();
  for (const slug of slugs) if (entries[slug] && entries[slug].entry) found.set(slug, entries[slug].entry);
  return found;
}

/** Everything identified so far, without going online. */
async function readIdentified(cacheFile) {
  const found = new Map();
  for (const [slug, cached] of Object.entries(await readCache(cacheFile))) {
    if (cached && cached.entry) found.set(slug, cached.entry);
  }
  return found;
}

module.exports = { identifySlugs, readIdentified, searchAircraft, entryForItem, accept, categoryFor, squash };
