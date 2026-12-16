// Bump this with every update you publish (and bump CACHE in sw.js to match).
// APP_UPDATED is the local date and time of the update: 'YYYY-MM-DDTHH:MM'.
export const APP_VERSION = '3.21';
export const APP_UPDATED = '2026-12-15T22:41';

export function versionLabel() {
  const d = new Date(APP_UPDATED.length > 10 ? APP_UPDATED : `${APP_UPDATED}T12:00`);
  const date = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `Version ${APP_VERSION} · updated ${date} at ${time}`;
}
