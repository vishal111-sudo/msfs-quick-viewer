import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Choice } from '@/components/ui/choice';
import { Icon } from '@/components/ui/icon';
import { Toggle } from '@/components/ui/toggle';

import { POPUP } from '../lib/focus.js';
import { plural } from '../lib/format.mjs';
import { aircraftText, cityOf, distance, filterRoutes, matchesText, routeChoices } from '../lib/routes.mjs';

const api = window.api;
// Shares the world geography with the scenery map, so it loads on first use.
const RouteMap = lazy(() => import('./RouteMap.jsx'));

const NO_FILTERS = { kind: '', family: '', airline: '', airlineName: '', owned: false };
/** `trail`: the airports gone through, the one showing last. `to`: the destination open. */
export const FLY_HOME = { trail: [], to: null, ...NO_FILTERS };

function Row({ airport, note, onOpen, onPoint }) {
  return (
    <li>
      <button
        type="button"
        className={`route-row${airport.owned ? ' owned' : ''}`}
        data-ident={airport.ident}
        onClick={() => onOpen(airport.ident)}
        onPointerEnter={onPoint && (() => onPoint(airport.ident))}
        onPointerLeave={onPoint && (() => onPoint(null))}
      >
        <span className="mono">{airport.ident}</span>
        <span className="route-place">{cityOf(airport)}</span>
        {note && <span className="route-distance">{note}</span>}
      </button>
    </li>
  );
}

/** One destination: who flies there, with what. */
function Destination({ route, onFrom, onScenery }) {
  const { to } = route;
  return (
    <div className="route-detail" id="route-detail">
      <p className="setting-note">
        {to.name}
        <br />
        {distance(route.nm)}
        {to.owned === 'addon' && ' · In your scenery'}
        {to.owned === 'handcrafted' && ' · Handcrafted in the sim'}
      </p>
      <div className="route-actions">
        <Button id="routes-onward" size="sm" onClick={() => onFrom(to.ident)}>
          Routes from here
        </Button>
        {to.packageId && (
          <Button size="sm" variant="outline" onClick={() => onScenery(to.packageId)}>
            Open scenery
          </Button>
        )}
      </div>
      <ul className="route-legs">
        {route.legs.map((leg) => (
          <li key={leg.airline.code}>
            <strong>{leg.airline.name}</strong>
            <span>{aircraftText(leg.aircraft)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Pick an airport, see where airlines go from it, and narrow by aircraft and
 * airline.
 *
 * @param {object} props.state see FLY_HOME; kept by the app, so it survives a
 *   look at another section
 * @param {object} props.scan changes when the library was read again
 */
export function FlyScreen({ state, onState, search, onClearSearch, scan, onScenery }) {
  const [airports, setAirports] = useState(null);
  const [found, setFound] = useState(null);
  const [pointed, setPointed] = useState(null);
  const ident = state.trail.at(-1) || null;
  const change = (patch) => onState((current) => ({ ...current, ...patch }));

  useEffect(() => {
    let live = true;
    api.flyAirports().then((list) => live && setAirports(list));
    return () => {
      live = false;
    };
  }, [scan]);
  useEffect(() => {
    let live = true;
    setPointed(null);
    if (!ident) setFound(null);
    else api.flyRoutes(ident).then((result) => live && setFound(result || { airport: { ident }, routes: [] }));
    return () => {
      live = false;
    };
  }, [ident, scan]);

  const from = ident && found && found.airport.ident === ident ? found.airport : null;
  const all = useMemo(() => (from ? found.routes : []), [from, found]);
  const text = search.trim().toLowerCase();
  const { kind, family, airline, airlineName, owned } = state;
  const filters = useMemo(() => ({ kind, family, airline, airlineName, owned, text }), [kind, family, airline, airlineName, owned, text]);
  const routes = useMemo(() => filterRoutes(all, filters), [all, filters]);
  const choices = useMemo(() => routeChoices(all, filters), [all, filters]);
  const yours = useMemo(
    () => (airports || []).filter((airport) => matchesText(airport, text)).sort((a, b) => cityOf(a).localeCompare(cityOf(b))),
    [airports, text],
  );
  const open = state.to ? routes.find((route) => route.to.ident === state.to) : null;
  const narrowed = Boolean(kind || family || airline || owned || text);

  const goFrom = (next) => {
    onClearSearch();
    onState((current) => ({ ...current, trail: [...current.trail, next], to: null }));
  };
  const goBack = () => onState((current) => (current.to ? { ...current, to: null } : { ...current, trail: current.trail.slice(0, -1) }));

  useEffect(() => {
    if (!ident) return undefined;
    const onKey = (event) => {
      if (document.querySelector(POPUP)) return;
      if (event.key === 'Escape' || (event.key === 'ArrowLeft' && event.altKey)) {
        event.preventDefault();
        goBack();
      }
    };
    const onMouse = (event) => event.button === 3 && goBack();
    document.addEventListener('keydown', onKey);
    document.addEventListener('mouseup', onMouse);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mouseup', onMouse);
    };
  }, [ident]);

  let heading = 'Your airports';
  let note = airports ? 'Pick one to see where airlines fly from it.' : '';
  if (open) {
    heading = `${ident} to ${open.to.ident}`;
    note = `${cityOf(from)} to ${cityOf(open.to)}`;
  } else if (ident) {
    heading = from && from.municipality ? `From ${from.municipality}` : `From ${ident}`;
    note = from ? `${ident} · ${narrowed ? `${routes.length} of ${plural(all.length, 'route', 'routes')}` : plural(all.length, 'route', 'routes')}` : '';
  }

  return (
    <>
      <header className="fly-head">
        <h1>Fly</h1>
        {from && all.length > 0 && (
          <div className="fly-filters">
            <Choice id="fly-kind" label="Aircraft type" items={choices.kinds} value={kind} onChange={(next) => change({ kind: next, family: '' })} />
            <Choice id="fly-family" label="Aircraft" items={choices.families} value={family} onChange={(next) => change({ family: next })} />
            <Choice
              id="fly-airline"
              label="Airline"
              items={choices.airlines}
              value={airline}
              onChange={(next) => change({ airline: next, airlineName: next && choices.airlines.find((item) => item.value === next).label })}
            />
            <Toggle id="fly-owned" variant="outline" size="sm" pressed={owned} onPressedChange={(next) => change({ owned: next })}>
              Only airports I have
            </Toggle>
          </div>
        )}
      </header>

      <div className="fly">
        <Suspense fallback={<div className="scenery-map" />}>
          <RouteMap
            airports={yours}
            from={from}
            routes={routes}
            all={all}
            lit={pointed || state.to}
            onFrom={goFrom}
            onTo={(next) => change({ to: next })}
            onPoint={setPointed}
          />
        </Suspense>

        <aside className="fly-side" aria-label={heading}>
          <div className="fly-side-head">
            {ident && (
              <Button id="fly-back" size="icon" variant="ghost" aria-label="Back" onClick={goBack}>
                <Icon name="back" />
              </Button>
            )}
            <div>
              <h2>{heading}</h2>
              <p>{note}</p>
            </div>
          </div>

          {open && <Destination route={open} onFrom={goFrom} onScenery={onScenery} />}
          {!open && from && routes.length > 0 && (
            <ul className="route-list" id="route-list">
              {routes.map((route) => (
                <Row key={route.to.ident} airport={route.to} note={distance(route.nm)} onOpen={(next) => change({ to: next })} onPoint={setPointed} />
              ))}
            </ul>
          )}
          {!ident && airports && yours.length > 0 && (
            <ul className="route-list" id="fly-airports">
              {yours.map((airport) => (
                <Row key={airport.ident} airport={airport} onOpen={goFrom} />
              ))}
            </ul>
          )}

          {from && all.length === 0 && <p className="setting-note">No airline routes are known from here.</p>}
          {from && all.length > 0 && routes.length === 0 && (
            <div id="fly-empty">
              <p className="setting-note">No routes match.</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  change({ ...NO_FILTERS, to: null });
                  onClearSearch();
                }}
              >
                Show all routes
              </Button>
            </div>
          )}
          {!ident && airports && yours.length === 0 && (
            <p className="setting-note">{text ? 'None of your airports match.' : 'None of your airports have airline routes.'}</p>
          )}
          {!open && routes.some((route) => route.likely) && (
            <p className="fly-key">Dashed: likely. The airline flies there and has this aircraft, but which one it uses is not on record.</p>
          )}
        </aside>
      </div>
    </>
  );
}
