// The page's share of looking like Windows: the accent colour, and letting
// Mica through where the window has it.

import { accentFor } from './accent.mjs';
import { resolvedTheme } from './ui.js';

let accentHex = null;

function paintAccent() {
  const root = document.documentElement;
  const found = accentFor(accentHex, resolvedTheme());
  // Without one, theme.css keeps its own Windows blue.
  for (const [name, rgb] of [['--accent-primary', found && found.accent], ['--on-accent', found && found.onAccent]]) {
    if (rgb) root.style.setProperty(name, `rgb(${rgb.join(', ')})`);
    else root.style.removeProperty(name);
  }
}

export async function startLook(api) {
  new MutationObserver(paintAccent).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  api.onAccentChanged((hex) => {
    accentHex = hex;
    paintAccent();
  });
  const look = await api.windowLook();
  accentHex = look.accent;
  document.documentElement.dataset.mica = look.mica ? 'on' : 'off';
  paintAccent();
}
