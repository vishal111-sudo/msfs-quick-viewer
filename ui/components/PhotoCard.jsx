import React from 'react';

/** A photo with a name on it: the one shape every card in the app takes. */
export const PhotoCard = React.forwardRef(function PhotoCard(
  { src, placeholder, title, note, badge, warn, dim, selected, small, className = '', onOpen, children, ...rest },
  ref,
) {
  return (
    <button
      {...rest}
      ref={ref}
      type="button"
      className={`card ${small ? 'small' : ''} ${src ? '' : 'plain'} ${className}`}
      data-dim={dim || undefined}
      aria-pressed={selected}
      onClick={onOpen}
    >
      {src ? <img src={src} alt="" loading="lazy" draggable={false} /> : placeholder && <span className="card-placeholder">{placeholder}</span>}
      {badge && <span className={`card-badge ${warn ? 'warn' : ''}`}>{badge}</span>}
      <span className="card-foot">
        <span className="card-title">{title}</span>
        {note && <span className="card-note">{note}</span>}
      </span>
      {children}
    </button>
  );
});
