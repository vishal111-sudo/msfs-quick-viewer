import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Segmented } from '@/components/ui/segmented';
import { Toaster } from '@/components/ui/sonner';

import { artStore, startSweep, stopSweep } from '../lib/art.js';
import {
  FACETS,
  SCENERY_FACETS,
  SCENERY_SORTS,
  SORTS,
  facetGroups,
  restoreFilters,
  selectedCount,
  serialiseFilters,
  toggleFilter,
  visibleAircraft,
} from '../lib/filters.mjs';
import { continentShelves, groupFamilies, shelvesOf, sortFamilies } from '../lib/families.mjs';
import { POPUP, moveBetweenCards } from '../lib/focus.js';
import { plural } from '../lib/format.mjs';
import { startLook } from '../lib/look.js';
import { applyTheme, followSystemTheme, toast } from '../lib/ui.js';

import { AircraftPage } from './AircraftPage.jsx';
import { CommandMenu } from './CommandMenu.jsx';
import { FamilyCard } from './FamilyCard.jsx';
import { FLY_HOME, FlyScreen } from './FlyScreen.jsx';
import { GridEmpty } from './GridEmpty.jsx';
import { Library } from './Library.jsx';
import { NavRail } from './NavRail.jsx';
import { PhotoNotice } from './PhotoNotice.jsx';
import { ScanSplash } from './ScanSplash.jsx';
import { SceneryCard } from './SceneryCard.jsx';
import { SceneryPage } from './SceneryPage.jsx';
import { SettingsPage } from './SettingsPage.jsx';
import { TitleBar } from './TitleBar.jsx';
import { Welcome } from './Welcome.jsx';

const api = window.api;

// Its own chunk: the world geography is most of a megabyte, and only this
// view needs it.
const SceneryMap = lazy(() => import('./SceneryMap.jsx'));

const HARDWARE = [
  { value: 'all', label: 'All' },
  { value: 'Yoke', label: 'Yoke' },
  { value: 'Stick', label: 'Stick' },
];

const SCENERY_VIEWS = [
  { value: 'map', label: 'Map' },
  { value: 'shelves', label: 'Photos' },
];

export function App() {
  const [settings, setSettings] = useState(null);
  const [phase, setPhase] = useState('loading'); // loading | welcome | scanning | ready
  const [progress, setProgress] = useState({ stage: 'detect' });
  const [scan, setScan] = useState(null);

  const [section, setSection] = useState('aircraft');
  const [search, setSearch] = useState('');
  const [sorts, setSorts] = useState({ aircraft: 'aircraft', scenery: 'name' });
  const [size, setSize] = useState('medium');
  // Each section keeps its own filters: "Airliner" means nothing to scenery.
  const [filterSets, setFilterSets] = useState(() => ({ aircraft: new Map(), scenery: new Map() }));

  const [detailId, setDetailId] = useState(null);
  const [sceneryId, setSceneryId] = useState(null);
  const [sceneryView, setSceneryView] = useState('map');
  const [fly, setFly] = useState(FLY_HOME);
  // A shelf opened in full with "See all", for each section.
  const [openShelves, setOpenShelves] = useState({ aircraft: null, scenery: null });
  const [commandOpen, setCommandOpen] = useState(false);
  const [clearSignal, setClearSignal] = useState(0);
  const [explainPhotos, setExplainPhotos] = useState(false);

  const settingsRef = useRef(null);
  settingsRef.current = settings;
  const searchRef = useRef(null);
  const pasteRef = useRef(null);
  const contentRef = useRef(null);

  /* ---------- settings ---------- */

  const saveSettings = useCallback(async (patch) => {
    if (patch.theme) applyTheme(patch.theme);
    const next = await api.setSettings(patch);
    // Again now the window knows: "Match Windows" reads the theme from it.
    if (patch.theme) applyTheme(patch.theme);
    setSettings(next);
    return next;
  }, []);

  useEffect(() => followSystemTheme(() => settingsRef.current && settingsRef.current.theme), []);

  useEffect(() => {
    startLook(api).catch(() => {});
  }, []);

  /* ---------- scanning ---------- */

  useEffect(() => api.onScanProgress(setProgress), []);

  const runSweep = useCallback(async (aircraft, artSource) => {
    const found = await startSweep(aircraft, artSource);
    if (found === null) return; // abandoned for a newer sweep
    setExplainPhotos(false);
    if (found) toast(`Found ${plural(found, 'photo', 'photos')}`);
  }, []);

  const rescan = useCallback(async ({ quiet = false } = {}) => {
    // A quiet rescan swaps the results in without the splash or the toast.
    if (!quiet) {
      setPhase('scanning');
      setProgress({ stage: 'detect' });
    }
    stopSweep();
    try {
      const result = await api.scan();
      // The main process already resolved everything in the artwork cache,
      // so a relaunch paints at once instead of asking card by card.
      artStore.reset(result.aircraft);
      setScan(result);
      setPhase('ready');
      if (result.stats.aircraft > 0 && !quiet) {
        toast(`Found ${plural(result.stats.aircraft, 'aircraft', 'aircraft')} and ${plural(result.scenery.packages.length, 'scenery package', 'scenery packages')} in ${(result.durationMs / 1000).toFixed(1)}s`);
      }
      runSweep(result.aircraft, (settingsRef.current || {}).artSource);
    } catch (err) {
      setPhase('ready');
      toast(`Scan failed: ${err.message}`, 'error');
    }
  }, [runSweep]);

  // Stock aircraft the catalog lacked were just named by a lookup.
  useEffect(
    () =>
      api.onScanImproved(async (count) => {
        await rescan({ quiet: true });
        toast(`Filled in ${plural(count, 'stock aircraft', 'stock aircraft')} from Wikidata`);
      }),
    [rescan],
  );

  useEffect(() => {
    (async () => {
      const loaded = await api.getSettings();
      applyTheme(loaded.theme);
      setSettings(loaded);
      setSize(loaded.cardSize || 'medium');
      setFilterSets({
        aircraft: restoreFilters(loaded.lastFilters),
        scenery: restoreFilters(loaded.lastSceneryFilters),
      });
      setSection(['scenery', 'fly'].includes(loaded.lastSection) ? loaded.lastSection : 'aircraft');
      setSceneryView(loaded.lastSceneryView === 'shelves' ? 'shelves' : 'map');
      if (!loaded.welcomed) setPhase('welcome');
      else rescan();
    })();
  }, [rescan]);

  async function finishWelcome(artSource) {
    await saveSettings({ artSource, welcomed: true });
    setExplainPhotos(artSource !== 'off');
    await rescan();
  }

  /* ---------- view ---------- */

  const scenerySection = section === 'scenery';
  const settingsSection = section === 'settings';
  const flySection = section === 'fly';
  const list = scenerySection ? 'scenery' : 'aircraft';
  const filters = filterSets[list];
  const sort = sorts[list];
  const facets = scenerySection ? SCENERY_FACETS : FACETS;

  const setOpenShelf = useCallback((key) => {
    setOpenShelves((current) => ({ ...current, [list]: key }));
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, [list]);

  const updateFilters = useCallback(
    (next) => {
      setFilterSets((sets) => ({ ...sets, [list]: next }));
      const key = list === 'scenery' ? 'lastSceneryFilters' : 'lastFilters';
      api.setSettings({ [key]: serialiseFilters(next) }).catch(() => {});
    },
    [list],
  );

  const view = useMemo(
    () => ({ filters, search, hideDisabled: Boolean(!scenerySection && settings && settings.hideDisabled) }),
    [filters, search, settings, scenerySection],
  );
  const aircraft = scan ? scan.aircraft : [];
  const scenery = scan ? scan.scenery.packages : [];
  const all = scenerySection ? scenery : aircraft;
  const shown = useMemo(() => visibleAircraft(all, view, sort, facets), [all, view, sort, facets]);
  const groups = useMemo(() => facetGroups(all, view, facets), [all, view, facets]);
  const cards = useMemo(
    () => (scenerySection ? shown : sortFamilies(groupFamilies(shown, aircraft), sort)),
    [shown, scenerySection, aircraft, sort],
  );
  const shelves = useMemo(() => (scenerySection ? continentShelves(cards) : shelvesOf(cards)), [cards, scenerySection]);
  // Yoke or Stick keeps the shelves: it is a way of browsing. Anything
  // narrower is a search, and gets one grid of results.
  const narrowed = Boolean(search) || [...filters.keys()].some((key) => scenerySection || key !== 'control');
  const hardware = filters.get('control');
  const hardwareChoice = !hardware ? 'all' : hardware.size === 1 ? [...hardware][0] : null;

  // Looked up afresh, so a rescan or a rename keeps the page, and an aircraft
  // that has gone simply closes it.
  const detail = detailId ? aircraft.find((a) => a.id === detailId) : null;
  const detailVersions = useMemo(() => (detail ? aircraft.filter((a) => a.familyKey === detail.familyKey) : []), [detail, aircraft]);
  const sceneryDetail = sceneryId ? scenery.find((pkg) => pkg.id === sceneryId) : null;
  const pageOpen = !settingsSection && !flySection && Boolean(scenerySection ? sceneryDetail : detail);
  const artSource = (settings && settings.artSource) || 'wikipedia';

  function clearEverything() {
    updateFilters(new Map());
    setSearch('');
    setClearSignal((n) => n + 1);
  }

  const clearSearch = useCallback(() => {
    setSearch('');
    setClearSignal((n) => n + 1);
  }, []);

  const goBack = useCallback(() => {
    const id = scenerySection ? sceneryId : detailId;
    (scenerySection ? setSceneryId : setDetailId)(null);
    // Focus goes back to the card it came from, if it is still there.
    setTimeout(() => {
      const card = contentRef.current && contentRef.current.querySelector(`.card[data-id="${CSS.escape(id || '')}"]`);
      if (card) card.focus({ preventScroll: true });
    });
  }, [scenerySection, sceneryId, detailId]);

  function changeSection(next) {
    // The section you are in, clicked again, is the way home from a page.
    setDetailId(null);
    setSceneryId(null);
    if (next === section) {
      if (next === 'fly') setFly((current) => ({ ...current, trail: [], to: null }));
      return;
    }
    setSection(next);
    setSearch('');
    if (next !== 'settings') api.setSettings({ lastSection: next }).catch(() => {});
  }

  function showRoutes(ident) {
    changeSection('fly');
    setFly((current) => ({ ...current, trail: [ident], to: null }));
  }

  function chooseHardware(value) {
    const next = new Map(filters);
    if (value === 'all') next.delete('control');
    else next.set('control', new Set([value]));
    updateFilters(next);
  }

  function changeSceneryView(next) {
    setSceneryView(next);
    api.setSettings({ lastSceneryView: next }).catch(() => {});
  }

  function changeSort(next) {
    setSorts((current) => ({ ...current, [list]: next }));
  }

  function changeSize(next) {
    setSize(next);
    api.setSettings({ cardSize: next }).catch(() => {});
  }

  async function changeSource(next) {
    await saveSettings({ artSource: next });
    // Each source caches separately, so switching back is instant.
    artStore.reset(aircraft);
    runSweep(aircraft, next);
    toast(next === 'off' ? 'Online photos off' : 'Photo source changed');
  }

  async function turnPhotosOff() {
    await saveSettings({ artSource: 'off' });
    stopSweep();
    setExplainPhotos(false);
    toast('Photos are off. Turn them back on in Settings.');
  }

  async function chooseFolder() {
    const result = await api.addRoot();
    if (result.added) await rescan();
    else if (result.reason === 'not-a-packages-root') toast('That folder has no Community or StreamedPackages inside it');
  }

  const quietRescan = useCallback(() => rescan({ quiet: true }), [rescan]);
  const onArrows = useCallback((event) => {
    if (moveBetweenCards(event)) event.preventDefault();
  }, []);
  const openDetail = useCallback((id) => setDetailId(id), []);
  const openScenery = useCallback((id) => setSceneryId(id), []);
  const setPasteTarget = useCallback((fn) => {
    pasteRef.current = fn;
  }, []);

  /* ---------- keyboard and clipboard ---------- */

  useEffect(() => {
    function onKey(event) {
      if (phase !== 'ready') return;
      // Ctrl+K opens the jump menu from anywhere, including a text field.
      if (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey) && !event.altKey) {
        event.preventDefault();
        setCommandOpen((value) => !value);
        return;
      }
      if (pageOpen && !document.querySelector(POPUP) && (event.key === 'Escape' || (event.key === 'ArrowLeft' && event.altKey))) {
        event.preventDefault();
        goBack();
        return;
      }
      // "/" jumps to the search box, unless typing somewhere already or a page is in front.
      if (event.key !== '/' || settingsSection || pageOpen || commandOpen) return;
      const active = event.composedPath()[0];
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
      event.preventDefault();
      const input = searchRef.current;
      if (input) {
        input.focus();
        input.select();
      }
    }
    // The back button on a mouse.
    function onMouse(event) {
      if (event.button === 3 && pageOpen) goBack();
    }
    function onPaste() {
      // The clipboard is read in the main process; this only triggers it.
      if (pasteRef.current) pasteRef.current();
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('paste', onPaste);
    document.addEventListener('mouseup', onMouse);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('mouseup', onMouse);
    };
  }, [phase, settingsSection, pageOpen, commandOpen, goBack]);

  /* ---------- render ---------- */

  if (!settings) return <ScanSplash progress={progress} />;

  const versionsShown = scenerySection ? 0 : shown.length;
  const totalCards = scenerySection ? scenery.length : new Set(aircraft.map((a) => a.familyKey)).size;
  const extra = shown.reduce((sum, item) => sum + (scenerySection ? item.airports.length : item.liveryCount), 0);
  const counts = {
    shown: cards.length,
    total: totalCards,
    text: cards.length === totalCards ? `${totalCards}` : `${cards.length} of ${totalCards}`,
    detail: scenerySection
      ? `${plural(cards.length, 'package', 'packages')}, ${plural(extra, 'airport', 'airports')}`
      : `${plural(versionsShown, 'version', 'versions')}, ${plural(extra, 'livery', 'liveries')}`,
  };
  const unplaced = scenerySection ? shown.filter((pkg) => !pkg.airports.length).length : 0;
  const showMap = scenerySection && sceneryView === 'map';

  let body = null;
  if (phase === 'ready' && !cards.length) {
    body = <GridEmpty scan={scan} section={section} onClearFilters={clearEverything} onChooseFolder={chooseFolder} />;
  } else if (showMap && phase === 'ready') {
    body = (
      <>
        <Suspense fallback={<div className="scenery-map" />}>
          <SceneryMap
            packages={shown}
            stock={scan.scenery.stockAirports || []}
            onOpen={openScenery}
            terrain={Boolean(settings.mapTerrain)}
            onTerrain={(next) => saveSettings({ mapTerrain: next })}
            online={artSource !== 'off'}
          />
        </Suspense>
        {unplaced > 0 && (
          <p className="map-unplaced">
            {unplaced} {unplaced === 1 ? 'package has' : 'packages have'} no location. See Photos.
          </p>
        )}
      </>
    );
  }

  return (
    <div className="app">
      <TitleBar
        searchRef={searchRef}
        section={section}
        ready={phase === 'ready'}
        onSearch={setSearch}
        clearSignal={clearSignal}
        onCommand={() => setCommandOpen(true)}
      />

      <div className="layout">
        <NavRail section={section} onSection={changeSection} onRescan={() => rescan()} scanning={phase === 'scanning'} />

        <div className="stage-area">
          <main className="content" ref={contentRef} data-behind={pageOpen || undefined} inert={pageOpen} onKeyDown={onArrows}>
            {settingsSection ? (
              <SettingsPage
                settings={settings}
                scan={scan}
                size={size}
                onSize={changeSize}
                onSettings={saveSettings}
                onSourceChanged={changeSource}
                onRescan={rescan}
                onCacheCleared={() => artStore.reset([])}
              />
            ) : flySection ? (
              phase === 'ready' && (
                <FlyScreen
                  state={fly}
                  onState={setFly}
                  search={search}
                  onClearSearch={clearSearch}
                  scan={scan}
                  onScenery={(id) => {
                    changeSection('scenery');
                    setSceneryId(id);
                  }}
                />
              )
            ) : (
              <Library
                id={list}
                title={scenerySection ? 'Scenery' : 'Aircraft'}
                counts={counts}
                photos={!scenerySection}
                quick={
                  scenerySection ? (
                    <Segmented id="scenery-view" label="View" value={sceneryView} onChange={changeSceneryView} options={SCENERY_VIEWS} />
                  ) : (
                    <Segmented id="hardware" label="Yoke or stick" value={hardwareChoice} onChange={chooseHardware} options={HARDWARE} />
                  )
                }
                groups={groups}
                selectedTotal={selectedCount(filters)}
                onToggle={(key, value) => updateFilters(toggleFilter(filters, key, value))}
                onClearAll={() => updateFilters(new Map())}
                sorts={scenerySection ? SCENERY_SORTS : SORTS}
                sort={sort}
                onSort={changeSort}
                shelves={shelves}
                openShelf={openShelves[list]}
                onOpenShelf={setOpenShelf}
                results={narrowed ? cards : null}
                size={size}
                renderCard={(item) =>
                  scenerySection ? (
                    <SceneryCard key={item.id} pkg={item} onOpen={openScenery} />
                  ) : (
                    <FamilyCard key={item.id} family={item} artSource={artSource} onOpen={openDetail} onChanged={quietRescan} />
                  )
                }
                notice={
                  <PhotoNotice
                    show={explainPhotos && !scenerySection}
                    artSource={artSource}
                    onTurnOff={turnPhotosOff}
                    onDismiss={() => setExplainPhotos(false)}
                  />
                }
              >
                {body}
              </Library>
            )}
          </main>

          {pageOpen && !scenerySection && (
            <AircraftPage
              aircraft={detail}
              versions={detailVersions}
              onSelect={openDetail}
              onBack={goBack}
              onPasteTarget={setPasteTarget}
              categories={scan.categories}
              onChanged={quietRescan}
            />
          )}
          {pageOpen && scenerySection && <SceneryPage pkg={sceneryDetail} onBack={goBack} onOpen={openScenery} onRoutes={showRoutes} />}
        </div>
      </div>

      {phase === 'welcome' && <Welcome initialSource={settings.artSource} onStart={finishWelcome} />}
      {(phase === 'scanning' || phase === 'loading') && <ScanSplash progress={progress} />}

      <CommandMenu
        open={commandOpen}
        onOpenChange={setCommandOpen}
        aircraft={aircraft}
        scenery={scenery}
        section={section}
        sceneryView={sceneryView}
        theme={settings.theme || 'dark'}
        onAircraft={(id) => {
          changeSection('aircraft');
          setDetailId(id);
        }}
        onScenery={(id) => {
          changeSection('scenery');
          setSceneryId(id);
        }}
        onSection={changeSection}
        onSceneryView={(next) => {
          changeSection('scenery');
          changeSceneryView(next);
        }}
        onTheme={(theme) => saveSettings({ theme })}
        onRescan={rescan}
        onSettings={() => changeSection('settings')}
      />

      <Toaster position="bottom-center" />
    </div>
  );
}
