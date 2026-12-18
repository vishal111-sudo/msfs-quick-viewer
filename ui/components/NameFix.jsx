import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Choice } from '@/components/ui/choice';
import { Input } from '@/components/ui/input';

import { toast } from '../lib/ui.js';

const api = window.api;

/** Why a stock aircraft has the name it has, in a sentence. */
const SOURCE_NOTES = {
  catalog: 'Named from the list of stock aircraft built into the app.',
  folder: 'Named from its folder: the app has no entry for this stock aircraft, and a search found nothing it could trust.',
};

/**
 * Where a stock aircraft's name came from, and a way to put it right.
 *
 * Stock packages are encrypted, so a name comes from the built-in list, a
 * search, or the folder name, and any of them can be wrong. The person can
 * pick the right aircraft from a search or type the name, and undo it later.
 * Saved on this computer only.
 */
export function NameFix({ aircraft, categories = [], onSaved }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [name, setName] = useState('');
  const [maker, setMaker] = useState('');
  const [category, setCategory] = useState('');

  // A different aircraft starts closed.
  useEffect(() => {
    setOpen(false);
    setResults(null);
  }, [aircraft.id]);

  if (!aircraft.sealed || !aircraft.stockSlug) return null;

  function start() {
    const current = aircraft.shortName || aircraft.name;
    setQuery(current);
    setName(current);
    setMaker(aircraft.manufacturer || '');
    setCategory(aircraft.category || 'Other');
    setResults(null);
    setOpen(true);
  }

  async function search(event) {
    event.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    const found = await api.searchNames(query).catch(() => ({ failed: true, results: [] }));
    setBusy(false);
    if (found.offline) toast('Photos are set to Off, so the app stays offline. Type the name below instead.');
    else if (found.failed) toast('The search did not answer. Try again, or type the name below.', 'error');
    setResults(found.results || []);
  }

  async function save(choice, message) {
    setBusy(true);
    const result = await api.correctName(aircraft.id, choice).catch(() => ({ ok: false }));
    setBusy(false);
    if (!result.ok) {
      toast(result.offline ? 'Photos are set to Off, so the app stays offline.' : 'Could not save that name', 'error');
      return;
    }
    setOpen(false);
    toast(message);
    onSaved();
  }

  const note =
    aircraft.nameSource === 'search' ? (
      <>
        Named by search. This is a stock aircraft the app has no entry for, and its files are encrypted, so its folder
        name was looked up on Wikidata and matched to "{aircraft.matched}". That is probably right, not certain.
      </>
    ) : aircraft.nameSource === 'hand' ? (
      <>Named by you. The app uses this name instead of its own for this stock aircraft.</>
    ) : (
      SOURCE_NOTES[aircraft.nameSource] || null
    );

  return (
    <div className="name-fix" id="name-fix">
      <p className="setting-note" id="identified-note" data-source={aircraft.nameSource}>
        {note}{' '}
        {!open && (
          <button type="button" className="text-action" id="name-fix-open" onClick={start}>
            {aircraft.nameSource === 'hand' ? 'Change it' : 'Wrong name?'}
          </button>
        )}
        {!open && aircraft.nameSource === 'hand' && (
          <>
            {' · '}
            <button
              type="button"
              className="text-action"
              id="name-fix-undo"
              disabled={busy}
              onClick={() => save(null, 'Back to the app’s own name')}
            >
              Undo
            </button>
          </>
        )}
      </p>

      {open && (
        <div className="name-fix-panel">
          <form className="name-fix-row" onSubmit={search}>
            <Input
              id="name-fix-query"
              value={query}
              aria-label="Search for the aircraft"
              placeholder="Search for the aircraft"
              onChange={(event) => setQuery(event.target.value)}
            />
            <Button type="submit" variant="outline" size="sm" disabled={busy || !query.trim()}>
              Search
            </Button>
          </form>

          {results && (
            <div className="name-fix-results" role="list" aria-label="Matching aircraft">
              {results.length === 0 && <p className="setting-note">Nothing found. Try other words, or type the name below.</p>}
              {results.map((result) => (
                <button
                  type="button"
                  role="listitem"
                  key={result.id}
                  disabled={busy}
                  onClick={() => save({ wikidata: result.id }, `Named ${result.label}`)}
                >
                  <span className="name-fix-label">{result.label}</span>
                  {result.description && <span className="name-fix-description">{result.description}</span>}
                </button>
              ))}
            </div>
          )}

          <p className="setting-note">Or type it:</p>
          <form
            className="name-fix-typed"
            onSubmit={(event) => {
              event.preventDefault();
              save({ name, manufacturer: maker, category }, `Named ${[maker, name].filter(Boolean).join(' ')}`);
            }}
          >
            <Input id="name-fix-name" value={name} aria-label="Name" placeholder="Name" onChange={(event) => setName(event.target.value)} />
            <Input
              id="name-fix-maker"
              value={maker}
              aria-label="Manufacturer"
              placeholder="Manufacturer (optional)"
              onChange={(event) => setMaker(event.target.value)}
            />
            <Choice
              id="name-fix-category"
              label="Category"
              items={categories.map((value) => ({ value, label: value }))}
              value={category}
              onChange={setCategory}
            />
            <div className="name-fix-row">
              <Button type="submit" size="sm" disabled={busy || !name.trim()}>
                Save name
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
                Cancel
              </Button>
            </div>
          </form>
          <p className="setting-note">Saved on this computer only. Undo puts the app’s own name back.</p>
        </div>
      )}
    </div>
  );
}
