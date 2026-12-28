import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

import { artStore, chooseThumbnail, requestArt, useArt, useCover, useLookedUp } from '../lib/art.js';
import { controlLabel, plural, versionLabel } from '../lib/format.mjs';
import { toast } from '../lib/ui.js';
import { ControlsNote } from './ControlsNote.jsx';
import { useLazyArt } from './FamilyCard.jsx';
import { NameFix } from './NameFix.jsx';
import { Facts, Fold, Page } from './Page.jsx';
import { PhotoCard } from './PhotoCard.jsx';
import { Shelf } from './Shelf.jsx';

const api = window.api;
const LIVERIES_IN_ROW = 24;

/**
 * What one package contributes to this aircraft. Without it the packages and
 * liveries were two unrelated lists: a livery pack showed up as a package,
 * its paint showed up under a generic name, and nothing connected the two.
 */
function packageAdds(aircraft, pkg) {
  const liveries = aircraft.liveries.filter((livery) => livery.packageFolder === pkg.folderName);
  const ships = (aircraft.basePackageFolders || []).includes(pkg.folderName);
  const paint = liveries.length
    ? `${liveries.length} ${liveries.length === 1 ? 'livery' : 'liveries'}${
        liveries.length <= 2 ? `: ${liveries.map((l) => (l.registration ? `${l.name} (${l.registration})` : l.name)).join(', ')}` : ''
      }`
    : '';
  if (ships) return paint ? `The aircraft, and ${paint}` : 'The aircraft';
  return paint ? `Adds ${paint}` : '';
}

function VersionCard({ version, selected, onSelect }) {
  const src = useCover([version]);
  const lookedUp = useLookedUp(version.id);
  const ref = useRef(null);
  useLazyArt(ref, version.id, !src && !lookedUp);
  return (
    <PhotoCard
      ref={ref}
      src={src}
      selected={selected}
      title={version.name}
      note={version.liveryCount ? plural(version.liveryCount, 'livery', 'liveries') : null}
      badge={version.enabled ? version.developer : `${version.developer || ''} (disabled)`.trim()}
      dim={!version.enabled}
      data-id={version.id}
      aria-label={version.name}
      onOpen={() => onSelect(version.id)}
    />
  );
}

function LiveryCard({ livery }) {
  // The tail number, when the livery's own name leaves it out: for airline
  // paint it is often the only thing telling two apart.
  const tail = livery.registration && !livery.name.toUpperCase().includes(livery.registration) ? livery.registration : null;
  return (
    <figure className={`card small still ${livery.thumbnailUrl ? '' : 'plain'}`} title={livery.packageFolder ? `From ${livery.packageFolder}` : undefined}>
      {livery.thumbnailUrl && <img src={livery.thumbnailUrl} alt="" loading="lazy" />}
      <figcaption className="card-foot">
        <span className="card-title">{livery.name}</span>
        {tail && <span className="card-note">{tail}</span>}
      </figcaption>
    </figure>
  );
}

function Liveries({ liveries }) {
  const [all, setAll] = useState(false);
  if (!liveries.length) return null;
  if (!all) {
    return (
      <Shelf title="Liveries" count={liveries.length} className="liveries" onSeeAll={() => setAll(true)}>
        {liveries.slice(0, LIVERIES_IN_ROW).map((livery) => (
          <LiveryCard key={livery.id} livery={livery} />
        ))}
      </Shelf>
    );
  }
  return (
    <section className="shelf liveries">
      <header className="shelf-head">
        <h2>Liveries</h2>
        <span className="shelf-count">{liveries.length}</span>
        <button type="button" className="shelf-all" onClick={() => setAll(false)}>
          Show less
        </button>
      </header>
      <div className="livery-grid">
        {liveries.map((livery) => (
          <LiveryCard key={livery.id} livery={livery} />
        ))}
      </div>
    </section>
  );
}

/**
 * One aircraft family, with one of its versions selected.
 *
 * @param {object} props.aircraft the selected version
 * @param {object[]} props.versions every version in the family
 * @param {(fn: Function|null) => void} props.onPasteTarget hands App the paste action
 */
export function AircraftPage({ aircraft, versions, onSelect, onBack, onPasteTarget, categories, onChanged }) {
  const { id } = aircraft;
  const cover = useCover([aircraft]);
  const art = useArt(id);
  const [searching, setSearching] = useState(false);
  const several = versions.length > 1;

  // The card may never have scrolled into view, so make sure of the photo.
  useEffect(() => {
    if (!aircraft.thumbnailUrl) requestArt(id);
  }, [id, aircraft.thumbnailUrl]);

  const paste = useCallback(async () => {
    const pasted = await api.pasteArtOverride(id).catch(() => null);
    if (!pasted) {
      toast('No image on the clipboard');
      return;
    }
    artStore.set(id, pasted);
    toast('Photo set from clipboard');
  }, [id]);

  // Ctrl+V anywhere while this page is open pastes onto this aircraft.
  useEffect(() => {
    onPasteTarget(paste);
    return () => onPasteTarget(null);
  }, [paste, onPasteTarget]);

  async function findDifferent() {
    setSearching(true);
    const found = await requestArt(id, { force: true });
    setSearching(false);
    toast(found ? `Photo from ${found.pageTitle || 'Wikipedia'}` : 'No other photo found');
  }

  async function removeCustom() {
    await api.clearArtOverride(id);
    artStore.delete(id);
    toast('Custom photo removed');
  }

  const control = controlLabel(aircraft.control);
  const line = [
    several ? aircraft.name : aircraft.developer,
    control === 'Unknown' ? null : control,
    several ? `${versions.length} versions` : null,
    aircraft.liveryCount ? plural(aircraft.liveryCount, 'livery', 'liveries') : null,
    aircraft.enabled ? null : 'Disabled in sim',
  ].filter(Boolean);
  const engines = aircraft.engineCount ? `${aircraft.engineCount} × ${aircraft.engineType}` : aircraft.engineType;
  const engineSource = { search: ' (from Wikidata)', category: ' (from its category)' }[aircraft.engineSource] || '';

  return (
    <Page id="detail" resetKey={aircraft.familyKey} title={several ? aircraft.familyName : aircraft.name} line={line.join('  ·  ')} cover={cover} onBack={onBack}>
      {art && art.origin === 'online' && cover === art.url && (
        // CC BY-SA requires the photographer to be named wherever the photo shows.
        <p className="art-credit">
          Photo: {[art.attribution, art.license].filter(Boolean).join(' · ')}
          {art.attribution || art.license ? ' · ' : ''}
          <button type="button" className="text-action" onClick={() => api.openExternal(art.pageUrl || art.filePageUrl)}>
            {art.pageTitle || 'source'}
          </button>
        </p>
      )}

      {several && (
        <Shelf title="Versions" count={versions.length} className="versions">
          {versions.map((version) => (
            <VersionCard key={version.id} version={version} selected={version.id === id} onSelect={onSelect} />
          ))}
        </Shelf>
      )}

      <Liveries key={id} liveries={aircraft.liveries} />

      <Fold id="details-fold" title="Details and files">
        <h2 className="fold-title" id="version-name">
          {aircraft.name}
        </h2>
        <NameFix aircraft={aircraft} categories={categories} onSaved={onChanged} />

        <div className="fold-columns">
          <div className="fold-column">
            <Facts
              rows={[
                ['Developer', aircraft.developers.join(', ')],
                ['Manufacturer', aircraft.manufacturer],
                ['Model', aircraft.model],
                ['Variant', aircraft.variant],
                ['Category', aircraft.category],
                ['ICAO type', aircraft.icaoType],
                ['Type role', aircraft.typeRole],
                ['Engines', aircraft.engineType && aircraft.engineType !== 'Unknown' ? engines + engineSource : null],
                ['Wake category', aircraft.size === 'Unknown' ? null : aircraft.size],
                ['Version', versionLabel(aircraft)],
                ['Simulator', aircraft.sim],
                ['Variants', aircraft.variantNames && aircraft.variantNames.length > 1 ? aircraft.variantNames.join(', ') : null],
              ]}
            />
          </div>
          <div className="fold-column">
            <ControlsNote aircraft={aircraft} onSaved={onChanged} />
            <section className="section">
              <h3>Photo</h3>
              <div className="detail-actions">
                <Button variant="outline" size="sm" onClick={() => chooseThumbnail(id)}>
                  Choose a picture…
                </Button>
                <Button variant="outline" size="sm" title="Copy any picture, then paste it here (Ctrl+V)" onClick={paste}>
                  Paste image
                </Button>
                {!aircraft.thumbnailUrl && (
                  <Button variant="ghost" size="sm" disabled={searching} onClick={findDifferent}>
                    {searching ? 'Searching…' : 'Find a different photo'}
                  </Button>
                )}
                {art && art.origin === 'override' && (
                  <Button variant="ghost" size="sm" onClick={removeCustom}>
                    Remove custom photo
                  </Button>
                )}
              </div>
            </section>
          </div>
        </div>

        <section className="section">
          <h3>Packages ({aircraft.packages.length})</h3>
          {aircraft.packages.map((pkg) => (
            <div className="package" key={pkg.folderName}>
              <div className="package-head">
                <strong className="mono">{pkg.folderName}</strong>
                <span className="package-adds">{packageAdds(aircraft, pkg)}</span>
                <Badge variant="outline">{pkg.sourceLabel || pkg.source}</Badge>
                {pkg.version && (
                  <Badge variant="outline" className="mono">
                    v{pkg.version}
                  </Badge>
                )}
                {pkg.enabled === 'disabled' && <Badge variant="outline">disabled</Badge>}
              </div>
              {pkg.sealed ? (
                <div className="package-path">Streamed package: its contents are encrypted by the sim</div>
              ) : (
                <>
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
                </>
              )}
            </div>
          ))}
        </section>
      </Fold>
    </Page>
  );
}
