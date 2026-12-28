// Aircraft grouped into family cards, and cards into shelves.
//
// Filtering and searching happen on single aircraft first (filters.mjs), so a
// search looks inside families for free: what is left is grouped here.

import { controlLabel } from './format.mjs';

const COLLATE = { sensitivity: 'base', numeric: true };

function mostCommon(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  return [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best), [null, 0])[0];
}

/** One word for what to have on the desk. An unknown version does not count. */
function familyControl(versions) {
  const known = new Set(versions.map((v) => controlLabel(v.control)).filter((label) => label !== 'Unknown'));
  if (known.size > 1) return 'Mixed';
  return known.size ? [...known][0] : 'Unknown';
}

/**
 * @param {object[]} shown aircraft that pass the filters, in display order
 * @param {object[]} all every aircraft, so a card knows what it leaves out
 */
export function groupFamilies(shown, all) {
  const members = Map.groupBy(all, (a) => a.familyKey);
  return [...Map.groupBy(shown, (a) => a.familyKey)].map(([id, versions]) => {
    const family = members.get(id) || versions;
    return {
      id,
      // Alone in its family, an aircraft is better known by its own name.
      name: family.length === 1 ? family[0].name : family[0].familyName,
      category: mostCommon(family.map((v) => v.category)),
      control: familyControl(versions),
      versions,
      total: family.length,
      liveryCount: versions.reduce((sum, v) => sum + v.liveryCount, 0),
      developer: versions[0].developer,
    };
  });
}

/** The family's name, or the version's when a search came down to one of several. */
export function cardTitle(family) {
  return family.versions.length === 1 && family.total > 1 ? family.versions[0].name : family.name;
}

export function sortFamilies(families, sort) {
  const byName = (a, b) => cardTitle(a).localeCompare(cardTitle(b), undefined, COLLATE);
  if (sort === 'name') return [...families].sort(byName);
  if (sort === 'liveries') return [...families].sort((a, b) => b.liveryCount - a.liveryCount || byName(a, b));
  if (sort === 'developer') {
    return [...families].sort((a, b) => String(a.developer || '~').localeCompare(String(b.developer || '~'), undefined, COLLATE) || byName(a, b));
  }
  return families;
}

const SHELF_LABELS = {
  Airliner: 'Airliners',
  Piston: 'Piston aircraft',
  Turboprop: 'Turboprops',
  Helicopter: 'Helicopters',
  'Business Jet': 'Business jets',
  Glider: 'Gliders',
  Ultralight: 'Ultralights',
};

function toShelves(items, keyOf, lastKey, labelOf) {
  return [...Map.groupBy(items, keyOf)]
    .map(([key, held]) => ({ key, label: labelOf(key), items: held }))
    .sort((a, b) => (a.key === lastKey) - (b.key === lastKey) || b.items.length - a.items.length);
}

/** Families by category, fullest first, Other last. */
export function shelvesOf(families) {
  return toShelves(families, (f) => f.category || 'Other', 'Other', (key) => SHELF_LABELS[key] || key);
}

/** Scenery by continent. A package across two sits on the first. */
export function continentShelves(packages) {
  return toShelves(packages, (p) => (p.continents && p.continents[0]) || 'No location', 'No location', (key) => key);
}

/**
 * The picture for a set of versions: one chosen by hand, else the first found.
 * @param {(id: string) => {url: string, origin?: string}|null|undefined} artOf
 */
export function coverOf(versions, artOf) {
  const chosen = versions.map((v) => artOf(v.id)).find((art) => art && art.origin === 'override');
  if (chosen) return chosen.url;
  for (const v of versions) {
    const art = artOf(v.id);
    if (v.thumbnailUrl || art) return v.thumbnailUrl || art.url;
  }
  return null;
}
