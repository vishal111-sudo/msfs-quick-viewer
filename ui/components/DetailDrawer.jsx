import React, { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SidePanel, useLast } from '@/components/ui/side-panel';

import { artStore, requestArt, useArt } from '../lib/art.js';
import { orDash, versionLabel } from '../lib/format.mjs';
import { toast } from '../lib/ui.js';

const api = window.api;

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

function Row({ term, value }) {
  return (
    <>
      <dt>{term}</dt>
      <dd>{orDash(value)}</dd>
    </>
  );
}

/** The detail drawer. `onPasteTarget` hands App the paste action while open. */
export function DetailDrawer({ aircraft: current, open, onClose, onPasteTarget }) {
  const aircraft = useLast(current);
  const art = useArt(aircraft ? aircraft.id : '');
  const [searching, setSearching] = useState(false);
  const id = aircraft && aircraft.id;

  // The card may never have scrolled into view, so make sure a stock
  // aircraft's photo is fetched for the hero.
  useEffect(() => {
    if (open && aircraft && !aircraft.thumbnailUrl) requestArt(aircraft.id);
  }, [open, aircraft]);

  const paste = useCallback(async () => {
    if (!id) return;
    const pasted = await api.pasteArtOverride(id).catch(() => null);
    if (!pasted) {
      toast('No image on the clipboard');
      return;
    }
    artStore.set(id, pasted);
    toast('Thumbnail set from clipboard');
  }, [id]);

  // Ctrl+V anywhere while this drawer is open pastes onto this aircraft.
  useEffect(() => {
    onPasteTarget(open && id ? paste : null);
    return () => onPasteTarget(null);
  }, [open, id, paste, onPasteTarget]);

  if (!aircraft) return null;

  const heroSrc = aircraft.thumbnailUrl || (art && art.url);
  const chips = [
    aircraft.category,
    aircraft.variant,
    aircraft.engineLabel !== 'Unknown' ? aircraft.engineLabel : null,
    aircraft.size !== 'Unknown' ? aircraft.size : null,
    aircraft.icaoType,
    aircraft.source,
    aircraft.enabled ? null : 'Disabled in sim',
  ].filter(Boolean);

  async function setThumbnail() {
    const result = await api.setArtOverride(aircraft.id);
    if (!result) return;
    artStore.set(aircraft.id, result);
    toast('Thumbnail updated');
  }

  async function findDifferent() {
    setSearching(true);
    const found = await requestArt(aircraft.id, { force: true });
    setSearching(false);
    toast(found ? `Photo from ${found.pageTitle || 'Wikipedia'}` : 'No other photo found');
  }

  async function removeCustom() {
    await api.clearArtOverride(aircraft.id);
    artStore.delete(aircraft.id);
    toast('Custom thumbnail removed');
  }

  return (
    <SidePanel id="detail" open={open} title={aircraft.name} onClose={onClose}>
      <div className="detail">
        {heroSrc && (
          <div className="detail-hero">
            <img src={heroSrc} alt="" />
          </div>
        )}

        {art && art.origin === 'online' && (
          // CC BY-SA requires the photographer to be named wherever the photo shows.
          <p className="art-credit">
            Photo: {[art.attribution, art.license].filter(Boolean).join(' · ')}
            {art.attribution || art.license ? ' · ' : ''}
            <button type="button" className="text-action" onClick={() => api.openExternal(art.pageUrl || art.filePageUrl)}>
              {art.pageTitle || 'source'}
            </button>
          </p>
        )}

        <p className="detail-sub">{[aircraft.developer, aircraft.sim].filter(Boolean).join(' · ')}</p>
        {aircraft.identifiedBy === 'search' && (
          <p className="setting-note" id="identified-note">
            Named by search. This is a stock aircraft the app has no entry for, and its files are encrypted, so its
            folder name was looked up on Wikidata and matched to "{aircraft.matched}". That is probably right, not
            certain.
          </p>
        )}
        <div className="tags">
          {chips.map((value) => (
            <Badge key={value} variant="outline" className={value === aircraft.icaoType ? 'mono' : undefined}>
              {value}
            </Badge>
          ))}
        </div>

        <div className="detail-actions">
          <Button variant="outline" size="sm" onClick={setThumbnail}>
            Set thumbnail…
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
              Remove custom thumbnail
            </Button>
          )}
        </div>

        <section className="section">
          <h3>Details</h3>
          <dl className="kv">
            <Row term="Manufacturer" value={aircraft.manufacturer} />
            <Row term="Model" value={aircraft.model} />
            <Row term="Variant" value={aircraft.variant} />
            <Row term="ICAO type" value={aircraft.icaoType} />
            <Row term="Type role" value={aircraft.typeRole} />
            <Row
              term="Engines"
              value={`${aircraft.engineCount ? `${aircraft.engineCount} × ${aircraft.engineType}` : aircraft.engineType}${
                aircraft.engineSource === 'search' ? ' (from Wikidata)' : aircraft.engineSource === 'category' ? ' (from its category)' : ''
              }`}
            />
            <Row term="Wake category" value={aircraft.size} />
            <Row term="Developers" value={aircraft.developers.join(', ')} />
            <Row term="Version" value={versionLabel(aircraft)} />
          </dl>
        </section>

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

        {aircraft.variantNames && aircraft.variantNames.length > 1 && (
          <section className="section">
            <h3>Variants ({aircraft.variantNames.length})</h3>
            <div className="tags">
              {aircraft.variantNames.map((name) => (
                <Badge key={name} variant="outline">
                  {name}
                </Badge>
              ))}
            </div>
          </section>
        )}

        {aircraft.liveries.length > 0 && (
          <section className="section">
            <h3>Liveries ({aircraft.liveries.length})</h3>
            <div className="livery-grid">
              {aircraft.liveries.map((livery) => (
                <figure className="livery" key={livery.id} title={livery.packageFolder ? `From ${livery.packageFolder}` : undefined}>
                  <div className="livery-art">
                    {livery.thumbnailUrl ? (
                      <img src={livery.thumbnailUrl} alt="" loading="lazy" />
                    ) : (
                      <span className="placeholder">{livery.sealed ? 'encrypted' : 'no art'}</span>
                    )}
                  </div>
                  <figcaption className="livery-name">{livery.name}</figcaption>
                  {/* The tail number, when the livery's own name leaves it out: for
                      airline paint it is often the only thing telling two apart. */}
                  {livery.registration && !livery.name.toUpperCase().includes(livery.registration) && (
                    <span className="livery-reg mono">{livery.registration}</span>
                  )}
                </figure>
              ))}
            </div>
          </section>
        )}
      </div>
    </SidePanel>
  );
}
