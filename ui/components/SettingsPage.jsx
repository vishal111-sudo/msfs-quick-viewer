import React, { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Choice } from '@/components/ui/choice';
import { Segmented } from '@/components/ui/segmented';

import { installLabel, plural } from '../lib/format.mjs';
import { toast } from '../lib/ui.js';
import { Fold } from './Page.jsx';

const api = window.api;

const THEMES = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'Match Windows' },
];

const SIZES = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
];

/** One setting, the way Windows Settings lays a row out. */
function SettingRow({ title, note, children }) {
  return (
    <div className="setting-row">
      <div className="setting-text">
        <strong>{title}</strong>
        {note && <span className="setting-note">{note}</span>}
      </div>
      {children}
    </div>
  );
}

function ChipList({ label, items }) {
  if (!items || !items.length) return null;
  return (
    <>
      <p className="setting-note">{label}</p>
      <div className="tags">
        {items.slice(0, 24).map((item) => (
          <Badge key={item} variant="outline">
            {item}
          </Badge>
        ))}
        {items.length > 24 && <Badge variant="outline">+{items.length - 24} more</Badge>}
      </div>
    </>
  );
}

export function SettingsPage({ settings, scan, size, onSize, onSettings, onSourceChanged, onRescan, onCacheCleared }) {
  const [sources, setSources] = useState([]);
  const [cache, setCache] = useState(null);
  const [terrain, setTerrain] = useState(null);

  // Asked every time the page opens, since the cache grows as you browse.
  useEffect(() => {
    api.artSources().then((result) => setSources(result.sources)).catch(() => setSources([]));
    api.artCacheInfo().then(setCache).catch(() => setCache(null));
    api.terrainCacheInfo().then(setTerrain).catch(() => setTerrain(null));
  }, []);

  const artSource = settings.artSource || 'wikipedia';
  const sourceNote =
    artSource === 'off'
      ? 'The app makes no network requests at all.'
      : (sources.find((source) => source.id === artSource) || {}).note;
  // Before the list of sources arrives, the current one still needs a label.
  const sourceItems = [
    ...sources.map((source) => ({ value: source.id, label: source.label })),
    { value: 'off', label: 'Off: never use the network' },
  ];
  if (!sourceItems.some((item) => item.value === artSource)) sourceItems.unshift({ value: artSource, label: artSource });
  const diag = scan && scan.diagnostics;
  const orphans = (diag && diag.liveriesWithoutAircraft) || [];
  const sceneryPackages = scan && scan.scenery ? scan.scenery.packages : [];
  const noCode = sceneryPackages.filter((pkg) => pkg.airports.some((airport) => !airport.ident));

  async function addFolder() {
    const result = await api.addRoot();
    if (result.added) await onRescan();
    else if (result.reason === 'not-a-packages-root') toast('That folder has no Community or StreamedPackages inside it');
  }

  return (
    <div className="settings-page" id="settings">
      <h1>Settings</h1>

      <section className="section">
        <h3>Appearance</h3>
        <SettingRow title="Theme">
          <Choice id="setting-theme" label="Theme" items={THEMES} value={settings.theme || 'dark'} onChange={(value) => onSettings({ theme: value })} />
        </SettingRow>
        <SettingRow title="Photo size">
          <Segmented id="card-size" label="Photo size" value={size} onChange={onSize} options={SIZES} />
        </SettingRow>
      </section>

      <section className="section">
        <h3>Aircraft</h3>
        <SettingRow
          title="Photos for aircraft that have none"
          note={sourceNote || 'Stock aircraft are encrypted, with no picture on disk. An add-on’s own picture always comes first.'}
        >
          <Choice id="setting-art-source" label="Photo source" items={sourceItems} value={artSource} onChange={onSourceChanged} />
        </SettingRow>
        <SettingRow title="Saved photos" note={cache ? `${plural(cache.files, 'image', 'images')}, ${(cache.bytes / 1024 / 1024).toFixed(1)} MB on this computer` : null}>
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              await api.clearArtCache();
              setCache({ files: 0, bytes: 0 });
              onCacheCleared();
              toast('Saved photos cleared');
            }}
          >
            Clear
          </Button>
        </SettingRow>
        <SettingRow title="Hide aircraft disabled in the sim">
          <Checkbox
            id="setting-hide-disabled"
            aria-label="Hide aircraft disabled in the sim"
            checked={Boolean(settings.hideDisabled)}
            onCheckedChange={(checked) => onSettings({ hideDisabled: Boolean(checked) })}
          />
        </SettingRow>
      </section>

      <section className="section">
        <h3>Scenery map</h3>
        <SettingRow
          title="Saved terrain"
          note={terrain ? `${(terrain.bytes / 1024 / 1024).toFixed(1)} MB on this computer. Areas you have looked at work offline.` : null}
        >
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              await api.clearTerrainCache();
              setTerrain({ files: 0, bytes: 0 });
              toast('Saved terrain cleared');
            }}
          >
            Clear
          </Button>
        </SettingRow>
      </section>

      <section className="section">
        <h3>Packages folders</h3>
        {(scan ? scan.installs : []).map((install) => (
          <div className="root-row" key={install.packagesRoot}>
            <code className="mono">{install.packagesRoot}</code>
            <span className="root-tags">
              {install.store !== 'Manual' && <Badge variant="outline">{installLabel(install)}</Badge>}
              <Badge variant="outline">{install.store === 'Manual' ? 'added' : 'detected'}</Badge>
              {install.store === 'Manual' && (
                <button
                  type="button"
                  className="text-action"
                  onClick={async () => {
                    await api.removeRoot(install.packagesRoot);
                    await onRescan();
                  }}
                >
                  Remove
                </button>
              )}
            </span>
          </div>
        ))}
        <Button variant="outline" size="sm" onClick={addFolder}>
          Add a packages folder…
        </Button>
      </section>

      {diag && (
        // Where the app had to guess for this install, so a library it was
        // never tested against reports its own gaps.
        <Fold id="diagnostics" title="Scan diagnostics">
          <dl className="kv">
            <dt>Developer tags learned</dt>
            <dd>{diag.vendorTokensLearned}</dd>
            <dt>Stock aircraft not in catalog</dt>
            <dd>
              {diag.unknownStockAircraft.length
                ? `${diag.unknownStockAircraft.length}, named from their folder`
                : 'none'}
            </dd>
            <dt>Stock aircraft named by search</dt>
            <dd>
              {(diag.searchedStockAircraft || []).length
                ? `${diag.searchedStockAircraft.length}, probably right, not certain`
                : 'none'}
            </dd>
            <dt>Stock aircraft named by you</dt>
            <dd>{(diag.correctedStockAircraft || []).length || 'none'}</dd>
            <dt>Stock packages left out</dt>
            <dd>
              {(diag.skippedStockPackages || []).length
                ? `${diag.skippedStockPackages.length}, hold aircraft files but look like shared parts`
                : 'none'}
            </dd>
            <dt>Uncategorised</dt>
            <dd>
              {diag.uncategorised.length ? `${diag.uncategorised.length} listed under "Other"` : 'none'}
            </dd>
            <dt>Scenery airports with no code</dt>
            <dd>
              {noCode.length
                ? `${noCode.reduce((sum, pkg) => sum + pkg.airports.filter((a) => !a.ident).length, 0)}, in ${noCode.length} packages`
                : 'none'}
            </dd>
            <dt>Liveries with no aircraft</dt>
            <dd>
              {orphans.length ? `${orphans.length}: aircraft not installed, or not recognised` : 'none'}
            </dd>
          </dl>
          <ChipList label="Liveries with no aircraft" items={orphans} />
          <ChipList label="Scenery with airports that have no code" items={noCode.map((pkg) => pkg.title)} />
          <ChipList label="Developer tags" items={diag.vendorTokens} />
          <ChipList label="Named by search (folder: match)" items={diag.searchedStockAircraft} />
          <ChipList label="Named by you (folder: name)" items={diag.correctedStockAircraft} />
          <ChipList label="Not in catalog" items={diag.unknownStockAircraft} />
          <ChipList label="Stock packages left out" items={diag.skippedStockPackages} />
          <ChipList label="Uncategorised" items={diag.uncategorised} />
        </Fold>
      )}

      <section className="section">
        <h3>About</h3>
        <p className="setting-note">
          MSFS Quick Viewer is an unofficial, independent tool. It is not affiliated with, endorsed by, or connected to
          Microsoft or Asobo Studio. Microsoft Flight Simulator is a trademark of Microsoft Corporation.
        </p>
      </section>
    </div>
  );
}
