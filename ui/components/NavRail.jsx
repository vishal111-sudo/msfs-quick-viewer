import React from 'react';

import { Icon } from '@/components/ui/icon';

function Item({ id, icon, label, current, disabled, onClick }) {
  return (
    <button type="button" id={id} className="rail-item" aria-current={current ? 'page' : undefined} disabled={disabled} onClick={onClick}>
      <Icon name={icon} />
      <span>{label}</span>
    </button>
  );
}

export function NavRail({ section, onSection, onRescan, scanning }) {
  return (
    <nav className="rail" id="section" aria-label="Sections">
      <Item id="nav-aircraft" icon="aircraft" label="Aircraft" current={section === 'aircraft'} onClick={() => onSection('aircraft')} />
      <Item id="nav-scenery" icon="map" label="Scenery" current={section === 'scenery'} onClick={() => onSection('scenery')} />
      <Item id="nav-fly" icon="fly" label="Fly" current={section === 'fly'} onClick={() => onSection('fly')} />
      <span className="rail-gap" />
      <Item id="rescan" icon="refresh" label="Rescan" disabled={scanning} onClick={onRescan} />
      <Item id="open-settings" icon="settings" label="Settings" current={section === 'settings'} onClick={() => onSection('settings')} />
    </nav>
  );
}
