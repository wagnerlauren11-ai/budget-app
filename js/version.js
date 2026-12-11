// Bump this with every update you publish (and bump CACHE in sw.js to match).
export const APP_VERSION = '3.5';
export const APP_UPDATED = '2026-12-10';

export function versionLabel() {
  const d = new Date(`${APP_UPDATED}T12:00:00`);
  return `Version ${APP_VERSION} · updated ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
}
