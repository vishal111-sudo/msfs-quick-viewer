import React, { useEffect, useRef, useState } from 'react';

import { Icon } from '@/components/ui/icon';

/**
 * The window's title bar: name, search, and room on the right for the
 * buttons Windows draws there. Anything not a control drags the window.
 *
 * @param {(query: string) => void} props.onSearch debounced, lower-cased
 * @param {number} props.clearSignal bumps when the app clears the search
 */
export function TitleBar({ searchRef, section, ready, onSearch, clearSignal, onCommand }) {
  const [text, setText] = useState('');
  const timer = useRef(null);

  // Debounced: filtering 200+ aircraft on every keystroke is wasted work.
  useEffect(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onSearch(text.trim().toLowerCase()), 130);
    return () => clearTimeout(timer.current);
  }, [text, onSearch]);

  // Each section starts with a clean search rather than a term that means
  // nothing on the other side.
  useEffect(() => setText(''), [section, clearSignal]);

  return (
    <header className="titlebar">
      <span className="titlebar-name">MSFS Quick Viewer</span>
      {ready && section !== 'settings' && (
        <div className="titlebar-search">
          <Icon name="search" />
          <input
            id="search"
            ref={searchRef}
            type="text"
            spellCheck={false}
            autoComplete="off"
            aria-label={section === 'scenery' ? 'Search scenery' : 'Search aircraft'}
            placeholder={section === 'scenery' ? 'Search scenery' : 'Search aircraft'}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          {text ? (
            <button type="button" aria-label="Clear search" onClick={() => setText('')}>
              <Icon name="clear" />
            </button>
          ) : (
            <button type="button" id="open-command" className="titlebar-hint" title="Jump to any aircraft, scenery or action" onClick={onCommand}>
              Ctrl K
            </button>
          )}
        </div>
      )}
    </header>
  );
}
