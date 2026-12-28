import React, { useEffect, useRef, useState } from 'react';

import { Icon } from '@/components/ui/icon';

/**
 * One aircraft or airport, over the library it was opened from. The library
 * stays in place underneath, so going back lands exactly where you were.
 */
export function Page({ id, resetKey, title, line, cover, onBack, children }) {
  const back = useRef(null);
  const body = useRef(null);

  useEffect(() => back.current.focus({ preventScroll: true }), []);
  useEffect(() => {
    body.current.scrollTop = 0;
  }, [resetKey]);

  return (
    <article className="page" id={id} ref={body} aria-label={title}>
      <button type="button" className="back-button page-back" ref={back} aria-label="Back" title="Back (Esc)" onClick={onBack}>
        <Icon name="back" />
      </button>
      <header className={`hero ${cover ? '' : 'plain'}`}>
        {cover && <img src={cover} alt="" />}
        <div className="hero-text">
          <h1 className="page-title">{title}</h1>
          {line && <p className="hero-line">{line}</p>}
        </div>
      </header>
      <div className="page-body">{children}</div>
    </article>
  );
}

/** A section that stays folded until asked for. */
export function Fold({ id, title, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="fold" id={id}>
      <button type="button" className="fold-head" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {title}
        <Icon name="down" />
      </button>
      {open && <div className="fold-body">{children}</div>}
    </section>
  );
}

/** Rows of facts. One with nothing to say is left out. */
export function Facts({ rows, className = '' }) {
  return (
    <dl className={`kv ${className}`}>
      {rows
        .filter(([, value]) => value !== null && value !== undefined && value !== '')
        .map(([term, value]) => (
          <React.Fragment key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </React.Fragment>
        ))}
    </dl>
  );
}
