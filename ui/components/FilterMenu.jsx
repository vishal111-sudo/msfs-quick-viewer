import React from 'react';
import { Popover } from '@base-ui/react/popover';

import { Icon } from '@/components/ui/icon';

/** Every filter behind one button, so the page itself stays photos. */
export function FilterMenu({ groups, selectedTotal, onToggle, onClearAll }) {
  return (
    <Popover.Root>
      <Popover.Trigger id="open-filters" className="win-button">
        <Icon name="filter" />
        {selectedTotal ? `Filter (${selectedTotal})` : 'Filter'}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="flyout-positioner" side="bottom" align="end" sideOffset={6}>
          <Popover.Popup id="filters" className="flyout filter-flyout" aria-label="Filters">
            <div className="filter-columns">
              {groups.map((group) => (
                <section className="facet" key={group.key}>
                  <h3>{group.label}</h3>
                  {group.values.map(({ value, count, selected }) => (
                    <button type="button" key={value} className="facet-option" aria-pressed={selected} onClick={() => onToggle(group.key, value)}>
                      <span className="label">{value}</span>
                      <span className="count">{count}</span>
                    </button>
                  ))}
                </section>
              ))}
            </div>
            <footer className="filter-foot">
              <button type="button" className="win-button" disabled={!selectedTotal} onClick={onClearAll}>
                Clear all
              </button>
            </footer>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** What is filtering the page right now, each removable on the spot. */
export function FilterChips({ groups, onToggle, onClearAll }) {
  const active = groups.flatMap((group) => group.values.filter((v) => v.selected).map((v) => ({ key: group.key, label: group.label, value: v.value })));
  if (!active.length) return null;
  return (
    <div className="chips" id="filter-chips">
      {active.map(({ key, label, value }) => (
        <button type="button" key={`${key}:${value}`} className="chip" aria-label={`Remove ${label}: ${value}`} onClick={() => onToggle(key, value)}>
          {value}
          <Icon name="clear" />
        </button>
      ))}
      <button type="button" className="text-action" id="clear-filters" onClick={onClearAll}>
        Clear all
      </button>
    </div>
  );
}
