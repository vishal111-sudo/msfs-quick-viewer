import React from 'react';
import { Badge } from '@/components/ui/badge';
import { SidePanel, useLast } from '@/components/ui/side-panel';

import { airportPlace, formatCoordinates, orDash, statusNote } from '../lib/format.mjs';
import { toast } from '../lib/ui.js';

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

export function SceneryDrawer({ pkg: current, open, onClose, onOpen }) {
  const pkg = useLast(current);
  if (!pkg) return null;

  const located = pkg.airports.some((airport) => airport.identSource === 'location');
  const renamed = pkg.airports.some((airport) => airport.knownAs);
  const uncoded = pkg.airports.some((airport) => !airport.ident);
  const generated = pkg.airports.some((airport) => airport.stockTier === 'generated');
  const note = statusNote(pkg.status);

  return (
    <SidePanel id="scenery-detail" open={open} title={pkg.title} onClose={onClose}>
      <div className="detail">
        {pkg.thumbnailUrl && (
          <div className="detail-hero">
            <img src={pkg.thumbnailUrl} alt="" />
          </div>
        )}

        {pkg.developer && <p className="detail-sub">{pkg.developer}</p>}
        <div className="tags">
          <Badge variant="outline">{pkg.kindLabel}</Badge>
          <Badge variant="outline">{pkg.status}</Badge>
          <Badge variant="outline">{pkg.sourceLabel || pkg.source}</Badge>
        </div>

        <section className="section">
          <h3>Details</h3>
          <dl className="kv">
            <dt>Developer</dt>
            <dd>{orDash(pkg.developer)}</dd>
            <dt>Version</dt>
            <dd>{orDash(pkg.version)}</dd>
            <dt>Status</dt>
            <dd>{pkg.status}</dd>
          </dl>
          {note && <p className="setting-note">{note}</p>}
        </section>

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

        <section className="section">
          <h3>Package</h3>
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
        </section>
      </div>
    </SidePanel>
  );
}
