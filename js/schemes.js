// Color schemes. Each one tints the accent (buttons, links, highlights) and the backgrounds,
// in both light and dark mode. Chart colors and the red/amber/green status colors stay the same
// so charts and warnings read the same in every scheme.
//
// h = hue (0–360), c = accent strength, l = accent lightness in light mode, t = background tint strength.
export const SCHEMES = [
  { id: 'teal', name: 'Teal', h: 185, c: 0.12, original: true },
  { id: 'ocean', name: 'Ocean', h: 245, c: 0.15 },
  { id: 'sky', name: 'Sky', h: 228, c: 0.13 },
  { id: 'navy', name: 'Navy', h: 262, c: 0.12, l: 0.42 },
  { id: 'indigo', name: 'Indigo', h: 275, c: 0.17 },
  { id: 'violet', name: 'Violet', h: 295, c: 0.17 },
  { id: 'lavender', name: 'Lavender', h: 305, c: 0.1, l: 0.52 },
  { id: 'plum', name: 'Plum', h: 330, c: 0.14, l: 0.45 },
  { id: 'berry', name: 'Berry', h: 350, c: 0.17 },
  { id: 'rose', name: 'Rose', h: 10, c: 0.14, l: 0.52 },
  { id: 'coral', name: 'Coral', h: 30, c: 0.15, l: 0.53 },
  { id: 'terracotta', name: 'Terracotta', h: 42, c: 0.12, l: 0.5 },
  { id: 'honey', name: 'Honey', h: 75, c: 0.12, l: 0.5 },
  { id: 'olive', name: 'Olive', h: 115, c: 0.1, l: 0.48 },
  { id: 'forest', name: 'Forest', h: 148, c: 0.12, l: 0.45 },
  { id: 'emerald', name: 'Emerald', h: 160, c: 0.15 },
  { id: 'mint', name: 'Mint', h: 172, c: 0.1, l: 0.52 },
  { id: 'mocha', name: 'Mocha', h: 55, c: 0.05, l: 0.46 },
  { id: 'slate', name: 'Slate', h: 255, c: 0.04, l: 0.45 },
  { id: 'graphite', name: 'Graphite', h: 0, c: 0, l: 0.4, t: 0 },
];

const ok = (l, c, h) => `oklch(${l} ${c} ${h})`;

function vars(x) {
  const t = x.t ?? 1;
  const L = x.l ?? 0.5;
  return {
    light: {
      '--accent': ok(L, x.c, x.h),
      '--accent-text': '#ffffff',
      '--accent-soft': ok(0.95, Math.min(0.035, x.c / 3) * (x.c ? 1 : 0), x.h),
      '--bg': ok(0.975, 0.008 * t, x.h),
      '--surface-2': ok(0.955, 0.012 * t, x.h),
      '--border': ok(0.905, 0.014 * t, x.h),
    },
    dark: {
      '--accent': ok(0.8, Math.min(x.c, 0.14), x.h),
      '--accent-text': ok(0.22, Math.min(x.c, 0.06), x.h),
      '--accent-soft': ok(0.3, Math.min(x.c / 2.5, 0.05), x.h),
      '--bg': ok(0.165, 0.01 * t, x.h),
      '--surface': ok(0.2, 0.012 * t, x.h),
      '--surface-2': ok(0.235, 0.014 * t, x.h),
      '--border': ok(0.3, 0.016 * t, x.h),
    },
  };
}

// Swatch colors for the picker.
export function swatch(x) {
  if (x.original) return { light: '#0f766e', dark: '#2dd4bf', soft: '#e6f4f2' };
  const v = vars(x);
  return { light: v.light['--accent'], dark: v.dark['--accent'], soft: v.light['--accent-soft'] };
}

export function applyScheme(id) {
  const x = SCHEMES.find((s) => s.id === id);
  let el = document.getElementById('scheme-style');
  if (!x || x.original) {
    document.documentElement.removeAttribute('data-scheme');
    el?.remove();
    return;
  }
  if (document.documentElement.dataset.scheme === id && el) return;
  const v = vars(x);
  const block = (o) => Object.entries(o).map(([k, val]) => `${k}: ${val};`).join(' ');
  if (!el) {
    el = document.createElement('style');
    el.id = 'scheme-style';
    document.head.appendChild(el);
  }
  el.textContent = `
    :root[data-scheme] { ${block(v.light)} }
    @media (prefers-color-scheme: dark) { :root[data-scheme]:not([data-theme="light"]) { ${block(v.dark)} } }
    :root[data-scheme][data-theme="dark"] { ${block(v.dark)} }`;
  document.documentElement.dataset.scheme = id;
}
