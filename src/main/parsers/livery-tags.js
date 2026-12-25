'use strict';

// The sim's own rule for which paints an aircraft offers (MSFS 2024 layout):
//
//   livery.cfg             [Selection] required_tags = "ext_a359"
//   attachment.cfg         [Tags] tag.0 = "ext_a359"
//   attached_objects.cfg   [SIM_ATTACHMENT.n] attachment_root = "SimObjects\..."
//
// A preset is assembled from parts, parts can be assembled from further parts,
// and a livery fits a preset whose parts carry every tag it asks for. Presets
// and the parts they use often ship in different packages, so this can only be
// worked out once every package has been read.

/** `SimObjects\Airplanes\A350\attachments\x\Y` in one spelling. */
function partKeyOf(value) {
  return String(value || '')
    .split(/[\\/]+/)
    .map((piece) => piece.trim().toLowerCase())
    .filter((piece) => piece && piece !== '.')
    .join('/');
}

function normaliseTag(value) {
  return String(value || '').trim().toLowerCase();
}

/** The aircraft folder a part belongs to: everything before `/attachments/`. */
function folderOf(partKey) {
  return partKey.split('/attachments/')[0];
}

/** Every installed part by path, merged across packages. */
function indexParts(packages) {
  const parts = new Map();
  const folderTags = new Map();
  for (const pkg of packages) {
    for (const part of pkg.parts || []) {
      const known = parts.get(part.key) || { tags: new Set(), uses: new Set() };
      parts.set(part.key, known);
      const folder = folderOf(part.key);
      if (!folderTags.has(folder)) folderTags.set(folder, new Set());
      for (const tag of part.tags) {
        known.tags.add(tag);
        folderTags.get(folder).add(tag);
      }
      for (const used of part.uses) known.uses.add(used);
    }
  }
  return { parts, folderTags };
}

/** What a preset offers, and whether every part it is made of could be read. */
function offeredBy(preset, { parts }) {
  const tags = new Set();
  const seen = new Set();
  const queue = [...(preset.parts || [])];
  let complete = queue.length > 0;
  while (queue.length) {
    const key = queue.pop();
    if (seen.has(key)) continue;
    seen.add(key);
    const part = parts.get(key);
    if (!part) {
      complete = false;
      continue;
    }
    for (const tag of part.tags) tags.add(tag);
    queue.push(...part.uses);
  }
  return { tags, seen, complete };
}

/**
 * Which of several aircraft a livery fits.
 *
 * @param {string[]} required     the livery's `required_tags`
 * @param {object[][]} candidates each aircraft's presets
 * @param {object} index          from `indexParts`
 * @returns {{fits: number[], unselectable: boolean}} `unselectable` only when
 *   every part of every candidate was read and none of the parts in their
 *   folders carries one of the tags: nothing could ever offer the livery.
 */
function fitByTags(required, candidates, index) {
  const wanted = (required || []).map(normaliseTag).filter(Boolean);
  if (!wanted.length) return { fits: [], unselectable: false };

  const fits = [];
  const anywhere = new Set();
  let complete = candidates.length > 0;
  candidates.forEach((presets, position) => {
    if (!presets || !presets.length) complete = false;
    let matched = false;
    for (const preset of presets || []) {
      const offer = offeredBy(preset, index);
      if (!offer.complete) complete = false;
      for (const key of offer.seen) {
        for (const tag of index.folderTags.get(folderOf(key)) || []) anywhere.add(tag);
      }
      if (wanted.every((tag) => offer.tags.has(tag))) matched = true;
    }
    if (matched) fits.push(position);
  });

  const unselectable = !fits.length && complete && wanted.some((tag) => !anywhere.has(tag));
  return { fits, unselectable };
}

module.exports = { partKeyOf, normaliseTag, indexParts, fitByTags };
