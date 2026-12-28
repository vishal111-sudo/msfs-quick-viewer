import React, { useCallback, useEffect, useRef, useState } from 'react';

import { Icon } from '@/components/ui/icon';

/** One row of cards that scrolls sideways, with arrows when there is more. */
export function Shelf({ title, count, onSeeAll, className = '', children }) {
  const row = useRef(null);
  const [more, setMore] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    // A last scroll event can arrive after the shelf has gone.
    if (!row.current) return;
    const { scrollLeft, clientWidth, scrollWidth } = row.current;
    const next = { left: scrollLeft > 4, right: scrollLeft + clientWidth < scrollWidth - 4 };
    setMore((now) => (now.left === next.left && now.right === next.right ? now : next));
  }, []);

  useEffect(() => {
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row.current);
    return () => observer.disconnect();
  }, [measure, count]);

  const page = (direction) =>
    row.current.scrollBy({
      left: direction * row.current.clientWidth * 0.85,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });

  return (
    <section className={`shelf ${className}`} data-shelf={title}>
      <header className="shelf-head">
        <h2>{title}</h2>
        {count !== undefined && <span className="shelf-count">{count}</span>}
        {onSeeAll && (more.left || more.right) && (
          <button type="button" className="shelf-all" onClick={onSeeAll}>
            See all
            <Icon name="right" />
          </button>
        )}
      </header>
      <div className="shelf-frame">
        {more.left && (
          <button type="button" className="shelf-arrow left" tabIndex={-1} aria-hidden="true" onClick={() => page(-1)}>
            <Icon name="left" />
          </button>
        )}
        <div className="shelf-row" ref={row} onScroll={measure}>
          {children}
        </div>
        {more.right && (
          <button type="button" className="shelf-arrow right" tabIndex={-1} aria-hidden="true" onClick={() => page(1)}>
            <Icon name="right" />
          </button>
        )}
      </div>
    </section>
  );
}
