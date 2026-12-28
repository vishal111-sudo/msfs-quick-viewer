import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import {
  LABEL_ZOOM,
  clusterAction,
  clusterPoints,
  fitPoints,
  fitWorld,
  mapPoints,
  minScale,
  pickerPlace,
  project,
} from '../lib/map.mjs';
import { useMapView } from '../lib/map-view.js';
import { FEET, TINTS } from '../lib/terrain.mjs';
import { heightAt, onTerrain as onTerrainArrived, terrainMissing } from '../lib/terrain-tiles.js';
import { resolvedTheme, subscribeTheme } from '../lib/ui.js';
import { BaseMap, isLand } from './BaseMap.jsx';

const ZOOM_STEP = 1.6;
const CREDIT = 'Base map: Natural Earth';
// The licences of the height data ask for these words.
const TERRAIN_CREDIT = [
  'Terrain Tiles by Mapzen, hosted by AWS Open Data. Data from:',
  'U.S. Geological Survey (3DEP, SRTM, GMTED2010) and NOAA (ETOPO1)',
  'ArcticDEM, created from DigitalGlobe, Inc., imagery and funded under National Science Foundation awards 1043681, 1559691, and 1542736',
  '© Commonwealth of Australia (Geoscience Australia) 2017',
  '© offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich',
  'Contains information licensed under the Open Government Licence – Canada',
  'Produced using Copernicus data and information funded by the European Union - EU-DEM layers',
  'INEGI, Continental relief, 2016',
  'Copyright 2011 Crown copyright (c) Land Information New Zealand and the New Zealand Government (All rights reserved)',
  '© Kartverket',
  '© Environment Agency copyright and/or database right 2015. All rights reserved',
].join('\n');

export function MapControls({ zoomBy, onWorld }) {
  return (
    <div className="map-controls">
      <button type="button" aria-label="Zoom in" onClick={() => zoomBy(ZOOM_STEP)}>+</button>
      <button type="button" aria-label="Zoom out" onClick={() => zoomBy(1 / ZOOM_STEP)}>−</button>
      <button type="button" aria-label="Show the whole world" onClick={onWorld}>⌂</button>
    </div>
  );
}

export function MapCredit({ terrain }) {
  return (
    <p className="map-credit" title={terrain ? TERRAIN_CREDIT : undefined}>
      {terrain ? `${CREDIT}. Terrain: Mapzen, USGS, NOAA and others` : CREDIT}
    </p>
  );
}

/** What the colours mean, and the height under the pointer. */
function TerrainKey({ ground, missing, online }) {
  const theme = useSyncExternalStore(subscribeTheme, resolvedTheme);
  return (
    <div className="map-terrain-key" id="terrain-key">
      {missing ? (
        <p>
          {online
            ? 'Terrain could not be loaded. Check your connection, then move the map to try again.'
            : 'No terrain saved for this area. The network is off: change the photo source in Settings to load it.'}
        </p>
      ) : (
        <>
          <ul aria-label="Height above sea level, in feet">
            {TINTS.map((stop, index) => (
              <li key={stop.feet}>
                <span style={{ background: `rgb(${stop[theme].join(',')})` }} />
                {stop.feet.toLocaleString('en-US')}
                {index === TINTS.length - 1 ? '+ ft' : ''}
              </li>
            ))}
          </ul>
          <p ref={ground} id="ground-height">Point at the map for the height</p>
        </>
      )}
    </div>
  );
}

/** @param {boolean} props.online false when the person has turned the network off */
export function SceneryMap({ packages, stock = [], onOpen, terrain = false, onTerrain, online = true }) {
  const frame = useRef(null);
  const { size, view, setView, zoomBy, grab, move, release } = useMapView(frame, '.map-picker');
  const [picking, setPicking] = useState(null);
  const [showStock, setShowStock] = useState(false);
  const ground = useRef(null);
  const [arrived, setArrived] = useState(0);
  useEffect(() => onTerrainArrived(() => setArrived((count) => count + 1)), []);

  const points = useMemo(() => mapPoints(packages), [packages]);
  // Handcrafted stock airports: the sim's own detailed packages. Context, not
  // add-ons, so they are small, never clustered, and have no card to open.
  const stockPoints = useMemo(
    () =>
      stock
        .filter((airport) => Number.isFinite(airport.lat) && Number.isFinite(airport.lon))
        .map((airport) => {
          const [wx, wy] = project(airport.lat, airport.lon);
          return { ...airport, wx, wy };
        }),
    [stock],
  );
  const k = view ? view.k : 1;
  const clusters = useMemo(() => clusterPoints(points, k), [points, k]);

  useEffect(() => setPicking(null), [packages, k]);

  function activate(cluster) {
    const action = clusterAction(cluster, view, size.width, size.height);
    if (action === 'open') onOpen(cluster.points[0].id);
    else if (action === 'list') setPicking(cluster);
    else setView(fitPoints(cluster.points, size.width, size.height));
  }

  const onPointerDown = (event) => {
    if (grab(event)) setPicking(null);
  };
  // Written straight to the page: the pointer moves far too often to redraw for.
  function readGround(event) {
    if (!terrain || !ground.current || !view) return;
    const box = frame.current.getBoundingClientRect();
    const [wx, wy] = [(event.clientX - box.left - view.x) / view.k, (event.clientY - box.top - view.y) / view.k];
    const metres = heightAt(wx, wy, view.k);
    let text = 'Loading…';
    if (!isLand(wx, wy)) text = 'Water';
    else if (metres !== null) text = `Ground here: ${(Math.round((metres * FEET) / 10) * 10).toLocaleString('en-US')} ft`;
    ground.current.textContent = text;
  }
  const onPointerMove = (event) => {
    readGround(event);
    move(event);
  };

  const zoom = view && size ? view.k / minScale(size.width, size.height) : 1;
  const place = (cluster) => (view ? [cluster.wx * view.k + view.x, cluster.wy * view.k + view.y] : [0, 0]);
  const pickerAt = picking ? pickerPlace(...place(picking), picking.points.length, size.width, size.height) : null;
  // Where names must not go: under a marker or its code, or a button.
  const taken = useMemo(() => {
    if (!view || !size) return [];
    const buttons = [
      [0, 0, 340, 46],
      ...(terrain ? [[0, size.height - 76, 420, size.height]] : []),
      [size.width - 46, 0, size.width, 120],
      [size.width - 130, size.height - 24, size.width, size.height],
    ];
    const markers = clusters.map(({ wx, wy, points: held }) => {
      const [x, y] = [wx * view.k + view.x, wy * view.k + view.y];
      const reach = held.length > 1 ? 13 : 5;
      const code = held.length === 1 && zoom >= LABEL_ZOOM && held[0].ident ? 40 : 0;
      return [x - reach, y - reach, x + reach + code, y + reach];
    });
    return [...buttons, ...markers];
  }, [clusters, view, size, zoom, terrain]);
  const onScreen = ([x, y]) => size && x > -60 && y > -30 && x < size.width + 60 && y < size.height + 30;

  return (
    <div
      className="scenery-map"
      id="scenery-map"
      ref={frame}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={release}
      onPointerCancel={release}
    >
      {view && <BaseMap view={view} size={size} taken={taken} terrain={terrain} arrived={arrived} />}

      {view &&
        showStock &&
        stockPoints.map((airport) => {
          const at = place(airport);
          if (!onScreen(at)) return null;
          const off = airport.enabled === 'disabled';
          return (
            <span
              key={airport.ident}
              className={`map-stock${off ? ' off' : ''}`}
              style={{ transform: `translate(${at[0]}px, ${at[1]}px)` }}
              title={`${airport.ident}: ${airport.name || 'Stock airport'} (handcrafted stock${off ? ', switched off' : ''})`}
            />
          );
        })}

      {view &&
        clusters.map((cluster) => {
          const [x, y] = place(cluster);
          if (!onScreen([x, y])) return null;
          const count = cluster.points.length;
          const single = cluster.points[0];
          const label = count > 1 ? `${count} airports` : `${single.ident || 'Airport'}: ${single.title}`;
          return (
            <button
              type="button"
              key={cluster.key}
              className={`map-marker${count > 1 ? ' cluster' : ''}${cluster.conflict ? ' conflict' : ''}`}
              style={{ transform: `translate(${x}px, ${y}px)` }}
              aria-label={label}
              title={count > 1 ? undefined : label}
              onClick={() => activate(cluster)}
            >
              {count > 1 && count}
              {count === 1 && zoom >= LABEL_ZOOM && single.ident && <span className="map-label mono">{single.ident}</span>}
            </button>
          );
        })}

      {picking && (
        <div
          className="map-picker"
          style={{ transform: `translate(${pickerAt[0]}px, ${pickerAt[1]}px)` }}
          role="listbox"
          aria-label="Airports here"
        >
          {picking.points.map((point) => (
            <button type="button" key={point.key} title={point.title} onClick={() => onOpen(point.id)}>
              <span className="mono">{point.ident || '—'}</span>
              <span className="map-picker-title">{point.title}</span>
            </button>
          ))}
        </div>
      )}

      <div className="map-layers">
        <button
          type="button"
          id="toggle-terrain"
          aria-pressed={terrain}
          title={online ? 'Colour the land by height, with mountains shaded' : 'The network is off in Settings, so only areas you have already looked at can show'}
          onClick={() => onTerrain(!terrain)}
        >
          Terrain
        </button>
        {stockPoints.length > 0 && (
          <button
            type="button"
            id="toggle-stock-airports"
            aria-pressed={showStock}
            onClick={() => setShowStock((value) => !value)}
          >
            <span className="map-stock-key" aria-hidden="true" />
            Handcrafted stock airports ({stockPoints.length})
          </button>
        )}
      </div>
      {terrain && view && size && <TerrainKey ground={ground} missing={terrainMissing(view, size)} online={online} />}

      <MapControls zoomBy={zoomBy} onWorld={() => setView(fitWorld(size.width, size.height))} />

      <MapCredit terrain={terrain} />
    </div>
  );
}

export default SceneryMap;
