import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { clampView, fitWorld, zoomAt } from './map.mjs';

/**
 * A map that follows its frame's size, drags, and zooms with the wheel.
 * Shared by the scenery map and the route map.
 *
 * @param {object} frame ref to the element holding the map
 * @param {string} keep selector for what sits on the map and is not the map:
 *   pressing or scrolling it leaves the view alone
 */
export function useMapView(frame, keep) {
  const [size, setSize] = useState(null);
  const [view, setView] = useState(null);
  const drag = useRef(null);

  // Measure before painting, and follow the window. Keeping the pixel size in
  // state rather than using a viewBox keeps markers one size at every zoom.
  useLayoutEffect(() => {
    const element = frame.current;
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      if (!width || !height) return;
      setSize({ width, height });
      setView((current) => (current ? clampView(current, width, height) : fitWorld(width, height)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [frame]);

  // Wheel needs a non-passive listener to stop the page scrolling underneath.
  useEffect(() => {
    const element = frame.current;
    const onWheel = (event) => {
      // A long airport list scrolls; everywhere else the wheel is zoom.
      if (keep && event.target.closest(keep)) return;
      event.preventDefault();
      const box = element.getBoundingClientRect();
      const factor = event.deltaY < 0 ? 1.25 : 1 / 1.25;
      setView((current) => current && zoomAt(current, factor, event.clientX - box.left, event.clientY - box.top, box.width, box.height));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [frame, keep]);

  /** @returns {boolean} whether the map took the press */
  const grab = (event) => {
    if (event.target.closest(keep ? `button, ${keep}` : 'button')) return false;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY };
    return true;
  };
  const move = (event) => {
    if (!drag.current) return;
    const dx = event.clientX - drag.current.x;
    const dy = event.clientY - drag.current.y;
    drag.current = { x: event.clientX, y: event.clientY };
    setView((current) => clampView({ ...current, x: current.x + dx, y: current.y + dy }, size.width, size.height));
  };
  const release = () => {
    drag.current = null;
  };
  const zoomBy = (factor) => setView((current) => zoomAt(current, factor, size.width / 2, size.height / 2, size.width, size.height));

  return { size, view, setView, zoomBy, grab, move, release };
}
