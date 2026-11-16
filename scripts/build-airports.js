'use strict';

// Rebuilds src/main/data/airports.tsv and places.json from OurAirports
// (https://ourairports.com/data/, public domain).
//
//   node scripts/build-airports.js <folder holding airports.csv, countries.csv, regions.csv>
//
// The app uses this to say where a scenery package is: its airport records
// carry coordinates, and often no code. It is reference data about the world,
// keyed by position and by published airport codes. Nothing in it knows about
// any add-on.

const fs = require('node:fs');
const path = require('node:path');

const source = process.argv[2];
if (!source) {
  console.error('usage: node scripts/build-airports.js <folder with the OurAirports CSV files>');
  process.exit(1);
}
const OUT = path.join(__dirname, '..', 'src', 'main', 'data');

/** RFC 4180: quoted fields may hold commas, newlines and doubled quotes. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') field += char;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows;
  return body.filter((r) => r.length === header.length).map((r) => Object.fromEntries(header.map((name, i) => [name, r[i]])));
}

const read = (name) => parseCsv(fs.readFileSync(path.join(source, name), 'utf8').replace(/^﻿/, ''));
const clean = (value) => String(value || '').replace(/[\t\r\n]+/g, ' ').trim();

const TYPES = { large_airport: 'L', medium_airport: 'M', small_airport: 'S', heliport: 'H', seaplane_base: 'W', balloonport: 'B', closed: 'X' };

const lines = [];
for (const airport of read('airports.csv')) {
  const lat = Number(airport.latitude_deg);
  const lon = Number(airport.longitude_deg);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !TYPES[airport.type]) continue;
  // Every code an airport is known by, most official first. IATA is left
  // out: sims do not use it as an identifier, and three-letter codes collide
  // across systems. OurAirports gives an airport with no code of its own an
  // identifier like "US-3411"; that is a row number, not a code anyone uses.
  //
  // The first code is the one shown. A real ICAO code wins. Otherwise the
  // FAA's rule decides: a US identifier made only of letters takes a K in
  // front (DET is KDET), one with a digit in it never does (1C5 stays 1C5,
  // although GPS databases list a made-up K1C5).
  const local = clean(airport.local_code).toUpperCase();
  const order = /\d/.test(local)
    ? [airport.icao_code, local, airport.gps_code, airport.ident]
    : [airport.icao_code, airport.gps_code, local, airport.ident];
  const codes = [...new Set(order.map((c) => clean(c).toUpperCase()).filter((c) => c && !/^[A-Z]{2}-\d+$/.test(c)))];
  lines.push([
    codes.join('|'),
    clean(airport.name),
    lat.toFixed(5),
    lon.toFixed(5),
    clean(airport.iso_country),
    clean(airport.iso_region),
    clean(airport.municipality),
    TYPES[airport.type],
  ].join('\t'));
}

const CONTINENTS = { AF: 'Africa', AN: 'Antarctica', AS: 'Asia', EU: 'Europe', NA: 'North America', OC: 'Oceania', SA: 'South America' };
const countries = {};
for (const country of read('countries.csv')) countries[country.code] = [clean(country.name), CONTINENTS[country.continent] || ''];
const regions = {};
for (const region of read('regions.csv')) regions[region.code] = clean(region.name);

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'airports.tsv'), `${lines.join('\n')}\n`);
fs.writeFileSync(path.join(OUT, 'places.json'), `${JSON.stringify({ countries, regions })}\n`);
console.log(`${lines.length} airports, ${Object.keys(countries).length} countries, ${Object.keys(regions).length} regions`);
