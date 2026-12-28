import React, { useEffect, useMemo, useRef } from 'react';

import { useMapView } from '../lib/map-view.js';
import { LABEL_ZOOM, clusterPoints, fitPoints, fitWorld, minScale, project } from '../lib/map.mjs';
import { cityOf, distance, routeLines } from '../lib/routes.mjs';
import { BaseMap } from './BaseMap.jsx';
import { MapControls, MapCredit } from './SceneryMap.jsx';

const pointOf = (airport) => {
  const [wx, wy] = project(airport.lat, airport.lon);
  return { key: airport.ident, ident: airport.ident, title: cityOf(airport), wx, wy };
};
const pathOf = (from, to) =>
  routeLines(from, to)
    .map((line) => `M${line.map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`).join('L')}`)
    .join('');

/**
 * Your airports, or every route from one of them.
 *
 * @param {object[]} props.airports shown when no airport is chosen
 * @param {object|null} props.from the airport chosen
 * @param {object[]} props.routes what the filters leave
 * @param {object[]} props.all every route from it, which is what the map is framed to
 * @param {string|null} props.lit the destination pointed at or chosen
 */
export function RouteMap({ airports, from, routes, all, lit, onFrom, onTo, onPoint }) {
  const frame = useRef(null);
  const { size, view, setView, zoomBy, grab, move, release } = useMapView(frame);
  const measured = Boolean(size);

  // Framed when the airport changes, and left alone while filtering.
  useEffect(() => {
    if (!measured) return;
    const { width, height } = frame.current.getBoundingClientRect();
    setView(from && all.length ? fitPoints([from, ...all.map((route) => route.to)].map(pointOf), width, height, 60) : fitWorld(width, height));
  }, [measured, from && from.ident, all]);

  const k = view ? view.k : 1;
  const clusters = useMemo(() => (from ? [] : clusterPoints(airports.map(pointOf), k)), [from, airports, k]);
  const ends = useMemo(() => (from ? routes.map((route) => ({ route, point: pointOf(route.to) })) : []), [from, routes]);
  const paths = useMemo(() => (from ? new Map(all.map((route) => [route.to.ident, pathOf(from, route.to)])) : new Map()), [from, all]);
  const sure = useMemo(() => routes.filter((route) => !route.likely).map((route) => paths.get(route.to.ident)).join(''), [routes, paths]);
  const likely = useMemo(() => routes.filter((route) => route.likely).map((route) => paths.get(route.to.ident)).join(''), [routes, paths]);

  const at = ({ wx, wy }) => [wx * view.k + view.x, wy * view.k + view.y];
  const onScreen = ([x, y]) => x > -20 && y > -20 && x < size.width + 20 && y < size.height + 20;
  const close = view && size && view.k / minScale(size.width, size.height) >= LABEL_ZOOM;
  const origin = from && pointOf(from);
  const litRoute = lit && routes.find((route) => route.to.ident === lit);

  // The map's own names keep clear of the airports.
  const taken = useMemo(() => {
    if (!view) return [];
    const marks = from ? [pointOf(from), ...ends.filter((end) => end.route.to.owned).map((end) => end.point)] : clusters;
    return marks.map((mark) => {
      const [x, y] = at(mark);
      return [x - 13, y - 13, x + 13, y + 13];
    });
  }, [view, from, ends, clusters]);

  return (
    <div className="scenery-map route-map" id="route-map" ref={frame} onPointerDown={grab} onPointerMove={move} onPointerUp={release} onPointerCancel={release}>
      {view && (
        <>
          <BaseMap view={view} size={size} taken={taken} terrain={false} arrived={0} />
          {from && (
            <svg width={size.width} height={size.height} aria-hidden="true" className={routes.length > 40 ? 'many' : undefined} data-lit={litRoute ? '' : undefined}>
              <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
                {sure && <path id="routes-sure" d={sure} />}
                {likely && <path id="routes-likely" className="likely" d={likely} />}
                {litRoute && <path className={`lit${litRoute.likely ? ' likely' : ''}`} d={paths.get(lit)} />}
              </g>
            </svg>
          )}

          {clusters.map((cluster) => {
            const [x, y] = at(cluster);
            if (!onScreen([x, y])) return null;
            const count = cluster.points.length;
            const [single] = cluster.points;
            const label = count > 1 ? `${count} airports` : `${single.ident}: ${single.title}`;
            return (
              <button
                type="button"
                key={cluster.key}
                className={`map-marker${count > 1 ? ' cluster' : ''}`}
                style={{ transform: `translate(${x}px, ${y}px)` }}
                aria-label={label}
                title={label}
                onClick={() => (count > 1 ? setView(fitPoints(cluster.points, size.width, size.height)) : onFrom(single.ident))}
              >
                {count > 1 && count}
                {count === 1 && close && <span className="map-label mono">{single.ident}</span>}
              </button>
            );
          })}

          {ends.map(({ route, point }) => {
            const [x, y] = at(point);
            if (!onScreen([x, y])) return null;
            const { ident, owned } = route.to;
            const label = `${ident}: ${point.title}, ${distance(route.nm)}`;
            return (
              <button
                type="button"
                key={ident}
                className={`map-marker end${owned ? ' owned' : ''}${ident === lit ? ' lit' : ''}`}
                style={{ transform: `translate(${x}px, ${y}px)` }}
                aria-label={label}
                title={label}
                onClick={() => onTo(ident)}
                onPointerEnter={() => onPoint(ident)}
                onPointerLeave={() => onPoint(null)}
              >
                {(ident === lit || (owned && close)) && <span className="map-label mono">{ident}</span>}
              </button>
            );
          })}
          {origin && (
            <span className="map-marker origin" style={{ transform: `translate(${at(origin).join('px, ')}px)` }}>
              <span className="map-label mono">{from.ident}</span>
            </span>
          )}
        </>
      )}
      <MapControls zoomBy={zoomBy} onWorld={() => setView(fitWorld(size.width, size.height))} />
      <MapCredit terrain={false} />
    </div>
  );
}

export default RouteMap;
