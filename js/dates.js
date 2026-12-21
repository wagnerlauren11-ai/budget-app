// Date helpers. All periods use local time; ranges are { start, end } with end exclusive.

const pad = (n) => String(n).padStart(2, '0');

export function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function startOfWeek(d, weekStart) {
  const x = startOfDay(d);
  return addDays(x, -((x.getDay() - weekStart + 7) % 7));
}

export function periodRange(period, anchor, weekStart) {
  const a = new Date(anchor);
  if (period === 'week') {
    const start = startOfWeek(a, weekStart);
    return { start, end: addDays(start, 7) };
  }
  if (period === 'month') {
    return { start: new Date(a.getFullYear(), a.getMonth(), 1), end: new Date(a.getFullYear(), a.getMonth() + 1, 1) };
  }
  if (period === 'day') {
    const start = startOfDay(a);
    return { start, end: addDays(start, 1) };
  }
  return { start: new Date(a.getFullYear(), 0, 1), end: new Date(a.getFullYear() + 1, 0, 1) };
}

export function shiftAnchor(period, anchor, dir) {
  const a = new Date(anchor);
  if (period === 'week') return addDays(a, 7 * dir);
  if (period === 'month') return new Date(a.getFullYear(), a.getMonth() + dir, 1);
  return new Date(a.getFullYear() + dir, 0, 1);
}

export const inRange = (d, r) => d >= r.start && d < r.end;

export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const timeInput = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function fromInputs(dateStr, timeStr = '00:00') {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  return new Date(y, m - 1, d, hh || 0, mm || 0);
}

export function hms(ms) {
  const total = Math.floor(ms / 1000);
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

// Every date in the app reads month/day/2-digit year, digits only: 12/1/26.
export function shortDate(value) {
  if (!value) return '—';
  const d = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00`) : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.getMonth() + 1}/${d.getDate()}/${String(d.getFullYear()).slice(2)}`;
}

export const clockTime = (d) => new Date(d).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

export function periodLabel(period, range) {
  const s = range.start;
  if (period === 'year') return String(s.getFullYear());
  if (period === 'month') return s.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const last = addDays(range.end, -1);
  return `${shortDate(s)} – ${shortDate(last)}`;
}
