// The route map's rules: what the filters keep, what each menu offers, and
// the line a route takes over the globe.

import { project } from './map.mjs';

const KINDS = [
  ['wide', 'Wide-body jets'],
  ['narrow', 'Narrow-body jets'],
  ['regional', 'Regional jets'],
  ['turboprop', 'Turboprops'],
  ['piston', 'Piston aircraft'],
];

export const cityOf = (airport) => airport.municipality || airport.name || airport.ident;

export const matchesText = (airport, text) => !text || [airport.ident, airport.name, airport.municipality, airport.country].some((part) => part && part.toLowerCase().includes(text));

/**
 * @param {object[]} routes from the main process
 * @param {{kind?: string, family?: string, airline?: string, owned?: boolean, text?: string}} filters
 * @returns {object[]} the routes left, each with only the airlines and
 *   aircraft asked for. `likely` when an aircraft was asked for and none on
 *   the route is on record.
 */
export function filterRoutes(routes, { kind, family, airline, owned, text }) {
  const byAircraft = Boolean(kind || family);
  const out = [];
  for (const route of routes) {
    if ((owned && !route.to.owned) || !matchesText(route.to, text)) continue;
    const legs = [];
    for (const leg of route.legs) {
      if (airline && leg.airline.code !== airline) continue;
      const aircraft = byAircraft ? leg.aircraft.filter((a) => (!kind || a.kind === kind) && (!family || a.family === family)) : leg.aircraft;
      if (!byAircraft || aircraft.length) legs.push({ ...leg, aircraft });
    }
    if (legs.length) out.push({ ...route, legs, likely: byAircraft && !legs.some((leg) => leg.aircraft.some((a) => a.sure === 'flown')) });
  }
  return out;
}

/** What each menu can offer, given what the others are set to. */
export function routeChoices(routes, filters) {
  const legsWithout = (key) => filterRoutes(routes, { ...filters, [key]: undefined }).flatMap((route) => route.legs);
  const collate = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

  const kinds = new Set(legsWithout('kind').flatMap((leg) => leg.aircraft.map((a) => a.kind)));
  if (filters.kind) kinds.add(filters.kind);
  const families = new Set(legsWithout('family').flatMap((leg) => leg.aircraft.map((a) => a.family)));
  if (filters.family) families.add(filters.family);
  const airlines = new Map(legsWithout('airline').map((leg) => [leg.airline.code, leg.airline.name]));
  if (filters.airline && !airlines.has(filters.airline)) airlines.set(filters.airline, filters.airlineName || filters.airline);

  return {
    kinds: [{ value: '', label: 'All types' }, ...KINDS.filter(([value]) => kinds.has(value)).map(([value, label]) => ({ value, label }))],
    families: [{ value: '', label: 'All aircraft' }, ...[...families].sort(collate).map((family) => ({ value: family, label: family }))],
    airlines: [{ value: '', label: 'All airlines' }, ...[...airlines].sort((a, b) => collate(a[1], b[1])).map(([value, label]) => ({ value, label }))],
  };
}

/** Kept to what is known: a guess is never worded as a fact. */
export function aircraftText(aircraft) {
  if (!aircraft.length) return 'Aircraft not known';
  const names = aircraft.map((a) => (a.cargo ? `${a.family} cargo` : a.family)).join(', ');
  return aircraft[0].sure === 'likely' ? `Likely ${names}` : names;
}

export const distance = (nm) => `${nm.toLocaleString('en-US')} nm`;

const STEPS = 48;
const RAD = Math.PI / 180;

/**
 * The shortest way round the globe, in map units: one line, or two when it
 * crosses the date line.
 */
export function routeLines(from, to) {
  const vector = ({ lat, lon }) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
  const [a, b] = [vector(from), vector(to)];
  const angle = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  const lines = [[]];
  let last = from.lon;
  for (let i = 0; i <= STEPS; i += 1) {
    const t = i / STEPS;
    const [p, q] = angle < 1e-6 ? [1 - t, t] : [Math.sin((1 - t) * angle) / Math.sin(angle), Math.sin(t * angle) / Math.sin(angle)];
    const [x, y, z] = [0, 1, 2].map((n) => p * a[n] + q * b[n]);
    const lat = Math.atan2(z, Math.hypot(x, y)) / RAD;
    const lon = Math.atan2(y, x) / RAD;
    if (Math.abs(lon - last) > 180) {
      // Carry the line to the edge, and pick it up at the other.
      const edge = last > 0 ? 180 : -180;
      lines.at(-1).push(project(lat, edge));
      lines.push([project(lat, -edge)]);
    }
    lines.at(-1).push(project(lat, lon));
    last = lon;
  }
  return lines;
}
