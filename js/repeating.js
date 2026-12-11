// Spotting charges that repeat (same store, regular gaps, similar amounts) so they can become
// a bill or subscription, and offering to fill in a bill that has the same name but empty boxes.
import { parseDate } from './finance.js';

const DAY = 86400000;
// Frequency by typical gap in days.
const BANDS = [
  ['weekly', 5, 9, 3],
  ['biweekly', 12, 17, 2],
  ['monthly', 25, 36, 2],
  ['yearly', 345, 385, 2],
];
const key = (name) => String(name || '').trim().toLowerCase();
const median = (xs) => { const a = [...xs].sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };

export const recurringMissing = (r) => [
  ...(Number(r.amount) > 0 ? [] : ['amount']),
  ...(r.accountId ? [] : ['account']),
];

// What to fill in from a charge: amount, account and the schedule it implies.
function fromCharge(t, frequency) {
  const d = parseDate(t.date);
  return {
    amount: t.amount,
    accountId: t.accountId || null,
    frequency,
    dueDay: d.getDate(),
    weekday: d.getDay(),
    month: d.getMonth() + 1,
    anchorDate: t.date,
  };
}

export function repeatingSuggestions(s) {
  const skipped = new Set(s.settings.notRecurring || []);
  const groups = new Map();
  for (const t of s.transactions) {
    if (t.type !== 'expense' || !t.payee || t.recurringId || t.review) continue;
    const k = key(t.payee);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const add = [];
  const update = [];
  for (const [k, list] of groups) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    const last = list[list.length - 1];
    const existing = s.recurring.find((r) => r.kind !== 'income' && key(r.name) === k);
    if (existing) {
      // Same name already set up: only ask when boxes are empty.
      const missing = recurringMissing(existing);
      if (missing.length && !skipped.has(`upd:${existing.id}`)) {
        update.push({ item: existing, missing, last, ids: list.map((t) => t.id), fills: fromCharge(last, existing.frequency || 'monthly') });
      }
      continue;
    }
    if (skipped.has(k) || list.length < 2) continue;
    const gaps = list.slice(1).map((t, i) => Math.round((parseDate(t.date) - parseDate(list[i].date)) / DAY));
    const band = BANDS.find(([, lo, hi, min]) => list.length >= min && gaps.every((g) => g >= lo && g <= hi));
    if (!band) continue;
    const amounts = list.map((t) => t.amount);
    if (Math.max(...amounts) > Math.min(...amounts) * 1.25) continue; // amounts all over the place: shopping, not a bill
    // Stale ones (last charge more than two gaps ago) have probably stopped.
    if ((Date.now() - parseDate(last.date)) / DAY > median(gaps) * 2 + 3) continue;
    add.push({
      key: k,
      name: last.payee,
      count: list.length,
      last,
      ids: list.map((t) => t.id),
      kind: list.some((t) => t.category === 'subscriptions') ? 'subscription' : 'bill',
      fills: fromCharge(last, band[0]),
    });
  }
  return { add, update };
}
