import React from 'react';

import { Choice } from '@/components/ui/choice';
import { Icon } from '@/components/ui/icon';
import { Progress } from '@/components/ui/progress';

import { useSweep } from '../lib/art.js';
import { FilterChips, FilterMenu } from './FilterMenu.jsx';
import { Shelf } from './Shelf.jsx';

/** Photos arriving, in the corner of the eye rather than across the page. */
function PhotoProgress() {
  const sweep = useSweep();
  if (!sweep.running || !sweep.total) return null;
  return (
    <span className="art-progress" id="art-progress" title="Looking up photos for aircraft that have none">
      <span id="art-progress-text">
        Finding photos {sweep.done} / {sweep.total}
      </span>
      <Progress id="art-progress-bar" value={Math.round((sweep.done / sweep.total) * 100)} aria-label="Photos found" />
    </span>
  );
}

/**
 * The frame both libraries share: a heading with its tools, what is
 * filtering, then shelves, one opened shelf, or a grid of results.
 *
 * @param {object} props
 * @param {React.ReactNode} props.quick the switch beside the heading
 * @param {{key: string, label: string, items: object[]}[]} props.shelves
 * @param {string|null} props.openShelf a shelf shown in full
 * @param {object[]|null} props.results shown as a grid instead of shelves
 * @param {(item: object) => React.ReactNode} props.renderCard
 */
export function Library({
  id,
  title,
  counts,
  quick,
  photos,
  groups,
  selectedTotal,
  onToggle,
  onClearAll,
  sorts,
  sort,
  onSort,
  shelves,
  openShelf,
  onOpenShelf,
  results,
  size,
  renderCard,
  notice,
  children,
}) {
  const opened = openShelf && !results ? shelves.find((shelf) => shelf.key === openShelf) : null;
  const grid = results || (opened && opened.items);

  return (
    <>
      <header className="page-head">
        {opened && (
          <button type="button" className="back-button" id="shelf-back" aria-label="Back to all shelves" onClick={() => onOpenShelf(null)}>
            <Icon name="back" />
          </button>
        )}
        <h1>{opened ? opened.label : title}</h1>
        <span className="page-count" id="result-count" data-shown={counts.shown} data-total={counts.total} title={counts.detail}>
          {opened ? opened.items.length : counts.text}
        </span>
        {photos && <PhotoProgress />}
        <span className="page-tools">
          {quick}
          <FilterMenu groups={groups} selectedTotal={selectedTotal} onToggle={onToggle} onClearAll={onClearAll} />
          <Choice key={id} id="sort" label="Sort by" items={sorts} value={sort} onChange={onSort} />
        </span>
      </header>
      <FilterChips groups={groups} onToggle={onToggle} onClearAll={onClearAll} />
      {notice}
      {children ||
        (grid ? (
          <div className="card-grid" id="grid" data-size={size}>
            {grid.map(renderCard)}
          </div>
        ) : (
          <div id="shelves" data-size={size}>
            {shelves.map((shelf) => (
              <Shelf key={shelf.key} title={shelf.label} count={shelf.items.length} onSeeAll={() => onOpenShelf(shelf.key)}>
                {shelf.items.map(renderCard)}
              </Shelf>
            ))}
          </div>
        ))}
    </>
  );
}
