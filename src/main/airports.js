'use strict';

// The world's airports, for saying where a scenery package is.
//
// Data: OurAirports, public domain, bundled by scripts/build-airports.js. It
// is looked up two ways only: by position, and by a published airport code.
// Nothing here knows about any add-on, developer or folder name, so a package
// released tomorrow is located the same way as one released years ago.

const fs = require('node:fs');
const path = require('node:path');

const DATA = path.join(__dirname, 'data');
const CELL = 0.25; // degrees; a cell is at most 28 km across

const TYPE_LABELS = { L: 'Large airport', M: 'Medium airport', S: 'Small airport', H: 'Heliport', W: 'Seaplane base', B: 'Balloonport', X: 'Closed airport' };

let loaded = null;

function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

const cellOf = (lat, lon) => `${Math.floor(lat / CELL)}:${Math.floor(lon / CELL)}`;

/**
 * @param {{ airports: string, places: object }} [source] for tests; the
 *   bundled files otherwise
 */
function buildIndex(source) {
  const text = source ? source.airports : fs.readFileSync(path.join(DATA, 'airports.tsv'), 'utf8');
  const places = source ? source.places : JSON.parse(fs.readFileSync(path.join(DATA, 'places.json'), 'utf8'));
  const byCode = new Map();
  const grid = new Map();

  // Git may check the data file out with Windows line ends.
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const [codes, name, lat, lon, country, region, municipality, type] = line.split('\t');
    const [countryName, continent] = places.countries[country] || ['', ''];
    const airport = {
      codes: codes.split('|').filter(Boolean),
      name,
      lat: Number(lat),
      lon: Number(lon),
      country: countryName,
      continent,
      region: places.regions[region] || '',
      municipality,
      type: TYPE_LABELS[type] || '',
      closed: type === 'X',
    };
    for (const code of airport.codes) {
      if (!byCode.has(code)) byCode.set(code, []);
      byCode.get(code).push(airport);
    }
    const cell = cellOf(airport.lat, airport.lon);
    if (!grid.has(cell)) grid.set(cell, []);
    grid.get(cell).push(airport);
  }
  return { byCode, grid };
}

function index() {
  if (!loaded) loaded = buildIndex();
  return loaded;
}

/** Use a small index instead of the bundled one. Tests only. */
function useIndex(source) {
  loaded = source ? buildIndex(source) : null;
}

/** Every airport known by this code, anywhere. Codes are reused, so a list. */
function withCode(code) {
  return index().byCode.get(String(code || '').toUpperCase()) || [];
}

/**
 * Airports within `km` of a point, nearest first, each with its `distance`.
 */
function near(point, km) {
  const { grid } = index();
  const latSpan = km / 111;
  const lonSpan = km / (111 * Math.max(0.05, Math.cos((point.lat * Math.PI) / 180)));
  const found = [];
  for (let lat = Math.floor((point.lat - latSpan) / CELL); lat <= Math.floor((point.lat + latSpan) / CELL); lat += 1) {
    for (let lon = Math.floor((point.lon - lonSpan) / CELL); lon <= Math.floor((point.lon + lonSpan) / CELL); lon += 1) {
      for (const airport of grid.get(`${lat}:${lon}`) || []) {
        const distance = distanceKm(point, airport);
        if (distance <= km) found.push({ ...airport, distance });
      }
    }
  }
  return found.sort((a, b) => a.distance - b.distance);
}

module.exports = { withCode, near, distanceKm, useIndex };
