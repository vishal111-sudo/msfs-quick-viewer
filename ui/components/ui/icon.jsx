import * as React from 'react';

// Windows' own icon font: Segoe Fluent Icons on Windows 11, the same code
// points in Segoe MDL2 Assets on Windows 10. Part of Windows, so not bundled.
const GLYPHS = {
  aircraft: '\uE709',
  map: '\uE707',
  fly: '\uE724',
  settings: '\uE713',
  refresh: '\uE72C',
  search: '\uE721',
  clear: '\uE711',
  back: '\uE72B',
  filter: '\uE71C',
  left: '\uE76B',
  right: '\uE76C',
  down: '\uE70D',
  check: '\uE73E',
};

export function Icon({ name, className = '' }) {
  return (
    <span className={`icon ${className}`} aria-hidden="true">
      {GLYPHS[name]}
    </span>
  );
}
