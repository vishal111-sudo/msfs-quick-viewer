// The Windows accent colour, made readable.
//
// People pick any colour at all, black and white included. Windows itself
// uses lighter shades of it on dark and darker ones on light; this does the
// same, stepping towards white or black until text in it clears 4.5:1.

// The surface with the least contrast in each theme (--bg-elevated).
const GROUND = { dark: [50, 50, 50], light: [229, 229, 229] };

function luminance(rgb) {
  const [r, g, b] = rgb.map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/**
 * @param {string} hex RRGGBB or RRGGBBAA, as Windows reports it
 * @param {'dark'|'light'} theme
 * @returns {{accent: number[], onAccent: number[], ground: number[]}|null}
 */
export function accentFor(hex, theme) {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex || '');
  if (!match) return null;
  const base = match.slice(1).map((part) => parseInt(part, 16));
  const ground = GROUND[theme] || GROUND.dark;
  const target = theme === 'light' ? 0 : 255;
  let accent = base;
  for (let step = 1; contrast(accent, ground) < 4.5 && step <= 20; step += 1) {
    accent = base.map((value) => Math.round(value + (target - value) * (step / 20)));
  }
  const black = [0, 0, 0];
  const white = [255, 255, 255];
  return { accent, onAccent: contrast(black, accent) >= contrast(white, accent) ? black : white, ground };
}
