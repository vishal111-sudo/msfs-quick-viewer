import React, { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

import { airportPlace, formatCoordinates, statusNote } from '../lib/format.mjs';
import { toast } from '../lib/ui.js';
import { Facts, Fold, Page } from './Page.jsx';

const api = window.api;

function Overlap({ title, note, items, onOpen }) {
  if (!items.length) return null;
  return (
    <section className="section">
      <h3>{title}</h3>
      <p className="setting-note">{note}</p>
      {items.map((item, index) => (
        <div className="overlap" key={`${item.ident || 'place'}-${index}`}>
          <span className="mono">{item.ident || formatCoordinates(item)}</span>
          <span>
            {item.with.map((other, position) => (
              <React.Fragment key={other.id}>
                {position > 0 && ', '}
                <button type="button" className="text-action" onClick={() => onOpen(other.id)}>
                  {other.title}
                </button>
              </React.Fragment>
            ))}
          </span>
        </div>
      ))}
    </section>
  );
}

export function SceneryPage({ pkg, onBack, onOpen, onRoutes }) {
  // Which of its airports have airline routes to show.
  const [routed, setRouted] = useState([]);
  useEffect(() => {
    let live = true;
    setRouted([]);
    api.flyRouted(pkg.id).then((idents) => live && setRouted(idents));
    return () => {
      live = false;
    };
  }, [pkg]);
  const located = pkg.airports.some((airport) => airport.identSource === 'location');
  const renamed = pkg.airports.some((airport) => airport.knownAs);
  const uncoded = pkg.airports.some((airport) => !airport.ident);
  const generated = pkg.airports.some((airport) => airport.stockTier === 'generated');
  const note = statusNote(pkg.status);

  return (
    <Page
      id="scenery-detail"
      resetKey={pkg.id}
      title={pkg.title}
      line={[pkg.developer, pkg.kindLabel, pkg.status].filter(Boolean).join('  ·  ')}
      cover={pkg.thumbnailUrl}
      onBack={onBack}
    >
      {note && <p className="setting-note">{note}</p>}

      {routed.length === 1 && (
        <Button id="show-routes" className="justify-self-start" onClick={() => onRoutes(routed[0])}>
          Show routes from {routed[0]}
        </Button>
      )}

      <Overlap
        title="Possible conflicts"
        note="Another developer's add-on also defines this airport, and both are loaded. That can be a real clash, or one can be a patch for the other, so check before removing anything."
        items={pkg.conflicts}
        onOpen={onOpen}
      />
      <Overlap
        title="Same developer"
        note="Another package from this developer covers the same airport. This is often a deliberate pair."
        items={pkg.companions}
        onOpen={onOpen}
      />

      {pkg.stockAirports.length > 0 && (
        <section className="section">
          <h3>Over handcrafted stock airports</h3>
          <p className="setting-note">
            The sim ships its own handcrafted package for these. This add-on is meant to sit over it, so nothing is wrong.
          </p>
          <div className="tags">
            {pkg.stockAirports.map((ident) => (
              <Badge key={ident} variant="outline" className="mono">
                {ident}
                {(pkg.stockAirportsOff || []).includes(ident) ? ' · stock version off' : ''}
              </Badge>
            ))}
          </div>
        </section>
      )}

      {pkg.airports.length > 0 && (
        <section className="section">
          <h3>Airports ({pkg.airports.length})</h3>
          <dl className="kv airport-list">
            {pkg.airports.map((airport, index) => (
              <React.Fragment key={`${airport.ident || 'unknown'}-${index}`}>
                <dt className="mono">
                  {airport.ident || 'No code'}
                  {airport.identSource === 'location' ? ' *' : ''}
                  {airport.knownAs ? ' †' : ''}
                </dt>
                <dd>
                  {airport.name && (
                    <span className="airport-name">
                      {airport.name}
                      {airport.knownAs ? ` (${airport.knownAs})` : ''}
                      {airport.closed ? ' · closed' : ''}
                    </span>
                  )}
                  {airportPlace(airport) && <span className="airport-place">{airportPlace(airport)}</span>}
                  <span className="airport-place mono">{formatCoordinates(airport)}</span>
                  {routed.length > 1 && routed.includes(airport.ident) && (
                    <button type="button" className="text-action" onClick={() => onRoutes(airport.ident)}>
                      Show routes
                    </button>
                  )}
                  {airport.stockTier && (
                    <span className="airport-place" data-tier={airport.stockTier}>
                      Without it: {airport.stockTier === 'handcrafted' ? 'handcrafted stock airport' : 'generated stock airport'}
                    </span>
                  )}
                </dd>
              </React.Fragment>
            ))}
          </dl>
          {located && (
            <p className="setting-note">* The scenery file stores no code. This is the airport at its coordinates.</p>
          )}
          {renamed && (
            <p className="setting-note">† The add-on's own code. The real airport at these coordinates is shown in brackets.</p>
          )}
          {generated && (
            <p className="setting-note">
              Generated: the sim has no package of its own for this airport, so it builds one from its airport data.
            </p>
          )}
          {uncoded && (
            <p className="setting-note">
              No code: the file stores none, and no single listed airport is at these coordinates.
            </p>
          )}
        </section>
      )}

      {pkg.kind === 'navdata' && (
        <section className="section">
          <h3>Airports</h3>
          <p className="setting-note">Navigation data covers airports worldwide, so it is not treated as scenery at any one place.</p>
        </section>
      )}

      <Fold title="Details and files">
        <Facts rows={[['Developer', pkg.developer], ['Version', pkg.version], ['Source', pkg.sourceLabel || pkg.source]]} />
        <div className="package">
          <div className="package-head">
            <strong className="mono">{pkg.folderName}</strong>
          </div>
          <div className="package-path mono">{pkg.dir}</div>
          <button
            type="button"
            className="text-action"
            onClick={async () => {
              if (!(await api.openPath(pkg.dir))) toast('Could not open that folder');
            }}
          >
            Open folder
          </button>
        </div>
      </Fold>
    </Page>
  );
}
