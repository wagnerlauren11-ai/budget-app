// Time-tracking math shared by the Time page and the Home dashboard.
import { inRange } from './dates.js';

export function entryHours(e) {
  return Math.max(0, (Date.parse(e.end) - Date.parse(e.start) - (e.breakMs || 0)) / 3.6e6);
}

export function entryEarnings(e) {
  return entryHours(e) * (Number(e.rate) || 0);
}

export function timerElapsedMs(t, now = Date.now()) {
  const end = t.pausedAt ? Date.parse(t.pausedAt) : now;
  return Math.max(0, end - Date.parse(t.start) - (t.pausedMs || 0));
}

export function totals(entries, range) {
  let hours = 0;
  let earned = 0;
  for (const e of entries) {
    if (!inRange(new Date(e.start), range)) continue;
    hours += entryHours(e);
    earned += entryEarnings(e);
  }
  return { hours, earned };
}

// Each project keeps one color slot (1–8) for life, so its color never changes
// between charts. Past 8 active projects, new ones share a gray "Other" color.
export function projectColor(p) {
  return p && p.colorSlot ? `var(--series-${p.colorSlot})` : 'var(--series-other)';
}

export function nextColorSlot(projects, exceptId) {
  const used = new Set(projects.filter((p) => !p.archived && p.id !== exceptId).map((p) => p.colorSlot));
  for (let i = 1; i <= 8; i++) if (!used.has(i)) return i;
  return 0;
}

export function fmtHours(h) {
  return `${(Math.round(h * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })} h`;
}
