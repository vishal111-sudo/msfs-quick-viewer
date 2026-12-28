// Arrow keys between cards, by where they are on screen: along a shelf, and
// up or down to the nearest card on the next one.

const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

const centre = (element) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return [left + width / 2, top + height / 2];
};

/** @returns {boolean} whether the key was an arrow that moved the focus */
export function moveBetweenCards(event) {
  const step = ARROWS[event.key];
  const from = event.target.closest && event.target.closest('button.card');
  if (!step || !from || event.altKey || event.ctrlKey) return false;
  const [x, y] = centre(from);
  const [dx, dy] = step;
  let best = null;
  let bestScore = Infinity;
  for (const card of event.currentTarget.querySelectorAll('button.card')) {
    if (card === from) continue;
    const [cx, cy] = centre(card);
    const along = (cx - x) * dx + (cy - y) * dy;
    const across = Math.abs((cx - x) * dy) + Math.abs((cy - y) * dx);
    // Left and right stay on the row; up and down take the closest column.
    if (along < 4 || (dx && across > 20)) continue;
    const score = dx ? along : along * 10 + across;
    if (score < bestScore) [best, bestScore] = [card, score];
  }
  if (!best) return false;
  best.focus({ preventScroll: true });
  best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return true;
}

/** A menu, list or dialog that Escape belongs to before the page does. */
export const POPUP = '[role=dialog], [role=menu], [role=listbox][data-open], [data-slot=select-content][data-open]';
