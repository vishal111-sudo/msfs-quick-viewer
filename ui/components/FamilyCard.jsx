import React, { memo, useEffect, useRef } from 'react';
import { ContextMenu } from '@base-ui/react/context-menu';

import { Icon } from '@/components/ui/icon';

import { chooseThumbnail, requestArt, useCover, useLookedUp } from '../lib/art.js';
import { cardTitle } from '../lib/families.mjs';
import { CONTROL_KINDS, controlDetail, placeholderLabel } from '../lib/format.mjs';
import { toast } from '../lib/ui.js';
import { PhotoCard } from './PhotoCard.jsx';

const api = window.api;

/**
 * One observer for every card: a card scrolled within 300px of the viewport
 * asks for its photo. requestArt() ignores aircraft already resolved.
 */
const pendingCards = new Map();
const observer = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      const id = pendingCards.get(entry.target);
      pendingCards.delete(entry.target);
      requestArt(id);
    }
  },
  { rootMargin: '300px' },
);

/** Fetch an aircraft's photo once its element is near the screen. */
export function useLazyArt(ref, id, needed) {
  useEffect(() => {
    const element = ref.current;
    if (!needed || !element) return undefined;
    pendingCards.set(element, id);
    observer.observe(element);
    return () => {
      observer.unobserve(element);
      pendingCards.delete(element);
    };
  }, [ref, id, needed]);
}

/** Yoke or stick, straight from a right-click. Applies to every version on the card. */
async function setControl(versions, kind, onChanged) {
  const results = await Promise.all(versions.map((v) => api.setControl(v.id, kind).catch(() => ({ ok: false }))));
  if (results.some((result) => !result.ok)) toast('Could not save that', 'error');
  else toast(kind ? `Set to ${controlDetail(kind)}` : 'Back to the app’s own answer');
  onChanged();
}

function FamilyCardImpl({ family, artSource, onOpen, onChanged }) {
  const { versions } = family;
  const first = versions[0];
  const src = useCover(versions);
  const lookedUp = useLookedUp(first.id);
  const ref = useRef(null);
  useLazyArt(ref, first.id, !src && !lookedUp && artSource !== 'off');

  const title = cardTitle(family);
  const folder = versions.flatMap((v) => v.packages).find((pkg) => !pkg.sealed && pkg.dir);
  const chosen = versions.every((v) => v.controlSource === 'hand' && v.control === first.control) ? first.control : 'auto';

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger
        render={
          <PhotoCard
            ref={ref}
            src={src}
            placeholder={placeholderLabel(first, artSource, lookedUp)}
            title={title}
            note={family.control === 'Unknown' ? null : <span className="card-control">{family.control}</span>}
            badge={versions.length > 1 ? `${versions.length} versions` : versions.every((v) => !v.enabled) ? 'Disabled' : null}
            dim={versions.every((v) => !v.enabled)}
            data-id={first.id}
            data-family={family.id}
            aria-label={`${title}${family.control === 'Unknown' ? '' : `, ${family.control}`}${versions.length > 1 ? `, ${versions.length} versions` : ''}`}
            onOpen={() => onOpen(first.id)}
          />
        }
      />
      <ContextMenu.Portal>
        <ContextMenu.Positioner className="flyout-positioner">
          <ContextMenu.Popup className="flyout menu">
            <ContextMenu.Item className="menu-item" onClick={() => onOpen(first.id)}>
              Open
            </ContextMenu.Item>
            <ContextMenu.Item
              className="menu-item"
              disabled={!folder}
              onClick={async () => {
                if (!(await api.openPath(folder.dir))) toast('Could not open that folder');
              }}
            >
              Open folder
            </ContextMenu.Item>
            <ContextMenu.Item className="menu-item" onClick={() => chooseThumbnail(first.id)}>
              Set photo…
            </ContextMenu.Item>
            <ContextMenu.Separator className="menu-separator" />
            <ContextMenu.SubmenuRoot>
              <ContextMenu.SubmenuTrigger className="menu-item">
                Yoke or stick
                <Icon name="right" className="menu-more" />
              </ContextMenu.SubmenuTrigger>
              <ContextMenu.Portal>
                <ContextMenu.Positioner className="flyout-positioner" sideOffset={2}>
                  <ContextMenu.Popup className="flyout menu">
                    <ContextMenu.RadioGroup value={chosen} onValueChange={(kind) => setControl(versions, kind === 'auto' ? null : kind, onChanged)}>
                      {['auto', ...CONTROL_KINDS].map((kind) => (
                        <ContextMenu.RadioItem key={kind} value={kind} closeOnClick className="menu-item check">
                          <span className="menu-mark">
                            <ContextMenu.RadioItemIndicator>
                              <Icon name="check" />
                            </ContextMenu.RadioItemIndicator>
                          </span>
                          {kind === 'auto' ? 'Let the app decide' : controlDetail(kind)}
                        </ContextMenu.RadioItem>
                      ))}
                    </ContextMenu.RadioGroup>
                  </ContextMenu.Popup>
                </ContextMenu.Positioner>
              </ContextMenu.Portal>
            </ContextMenu.SubmenuRoot>
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

export const FamilyCard = memo(FamilyCardImpl);
