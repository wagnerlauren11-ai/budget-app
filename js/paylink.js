// Imported payments for a specific bill, subscription or debt.
// Picking Bills, Subscriptions or Debt payments in Review shows a list of your bills,
// subscriptions or debts; the payment then counts for that bill's due date (no "Has this
// payment been completed?" question) or pays down that debt, once the imports are uploaded.
import { occurrences, monthRange, monthKey, parseDate, round2, daysBetween, shareFor, isRunning, runningMonths, monthLabel, nextMonth } from './finance.js';
import { planCandidates } from './plans.js';
import { dayKey, shortDate } from './dates.js';
import { storeKey } from './categorize.js';
import { money, escapeHtml } from './utils.js';

export const LINK_KINDS = { bills: 'bill', subscriptions: 'subscription', debt: 'debt' };
export const linkable = (cat) => Object.hasOwn(LINK_KINDS, cat);

const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

// What can be picked for a category: [{ id, name, card? }]
export function linkOptions(s, cat, t) {
  if (cat === 'debt') {
    return planCandidates(s).filter((d) => d.id !== t?.accountId)
      .map((d) => ({ id: d.id, name: d.name, card: d.kind === 'card' }));
  }
  const kind = LINK_KINDS[cat];
  if (!kind) return [];
  return s.recurring.filter((r) => r.kind === kind && r.active !== false).map((r) => ({ id: r.id, name: r.name }));
}

// The link chosen on a transaction: the bill/subscription id, or the debt or card id.
export const linkOf = (t) => t.recurringId || t.cardId || t.debtId || '';

// Amount already put toward one due date, from uploaded transactions and other waiting imports.
function paidToward(s, itemId, key, skipId) {
  return round2([...s.transactions, ...(s.imports || [])]
    .filter((x) => x.id !== skipId && x.recurringId === itemId)
    .reduce((a, x) => a + shareFor(x, key), 0));
}

// Rent payments already counted, for working out a waiting payment's month.
const rentSoFar = (s, item, skipId) => runningMonths(item, [...s.transactions, ...(s.imports || []).filter((x) => !x.review)].filter((x) => x.id !== skipId));

// A dropdown of rent months, set to the one the payment fills unless you choose another.
export function rentMonthSelect(s, itemId, skipId, chosen, attr) {
  const item = s.recurring.find((r) => r.id === itemId);
  if (!isRunning(item)) return '';
  const r = rentSoFar(s, item, skipId);
  const shown = chosen || r.open;
  const months = new Set([shown, r.open]);
  let mk = r.start < r.open ? r.start : r.open;
  const [y, m] = r.open.split('-').map(Number);
  const end = monthKey(new Date(y, m - 1 + 6, 1));
  // Also the two months before, for a late payment.
  const [sy, sm] = mk.split('-').map(Number);
  mk = monthKey(new Date(sy, sm - 3, 1));
  for (; mk <= end; mk = nextMonth(mk)) months.add(mk);
  return `<select ${attr} class="rent-month" aria-label="Rent month">${[...months].sort().map((k) => `<option value="${k}" ${k === shown ? 'selected' : ''}>${monthLabel(k)}</option>`).join('')}</select>`;
}

// Rent: what's left this month, this payment, and what will be left after it.
export function runningSummary(s, itemId, amount, skipId, chosen) {
  const item = s.recurring.find((r) => r.id === itemId);
  const total = Number(item?.amount) || 0;
  if (!isRunning(item)) return '';
  if (!total) return '<p class="muted small">Enter the monthly total under Bills › Manage to see what\'s left.</p>';
  const r = rentSoFar(s, item, skipId);
  if (chosen) Object.assign(r, { open: chosen, left: Math.max(0, round2(total - (r.paid.get(chosen) || 0))), after: nextMonth(chosen) });
  const pay = Number(amount) || 0;
  const extra = round2(pay - r.left);
  // The payments already counted toward this month, including checked ones not uploaded yet.
  const waiting = new Set((s.imports || []).map((x) => x.id));
  const counted = (r.parts.get(r.open) || []).sort((a, b) => a.t.date.localeCompare(b.t.date));
  return `<div class="running">
    <div><span>Left for ${monthLabel(r.open)}</span><strong>${money(r.left)} of ${money(total)}</strong></div>
    <div><span>This payment</span><strong>${money(pay)}</strong></div>
    <div><span>Left after this</span><strong>${money(Math.max(0, -extra))}</strong></div>
    <div class="running-list">
      <span class="muted small">Already counted</span>
      ${counted.map(({ t, amount: part }) => `<div class="small"><span>${shortDate(t.date)} · ${escapeHtml(t.payee || 'Rent')}${waiting.has(t.id) ? ' <span class="muted">(not uploaded yet)</span>' : ''}</span><span>${money(part)}</span></div>`).join('') || '<span class="muted small">Nothing yet.</span>'}
    </div>
    ${extra > 0.005 ? `<p class="muted small">The extra ${money(extra)} counts toward ${monthLabel(r.after)}.</p>` : ''}
  </div>`;
}

// Due dates of a bill or subscription around the payment, with paid status.
export function dueDates(s, itemId, t) {
  const item = s.recurring.find((r) => r.id === itemId);
  if (!item || isRunning(item)) return []; // rent has a running total instead of dates to pick
  const when = parseDate(t.date);
  const mk = monthKey(when);
  let dates = occurrences(item, monthRange(mk));
  if (!dates.length) {
    const prev = new Date(when.getFullYear(), when.getMonth() - 1, 1);
    const next = new Date(when.getFullYear(), when.getMonth() + 1, 1);
    dates = [...occurrences(item, monthRange(monthKey(prev))), ...occurrences(item, monthRange(monthKey(next)))];
  }
  const amount = Number(item.amount) || 0;
  return dates.map((d) => {
    const key = dayKey(d);
    const before = paidToward(s, item.id, key, t.id);
    return { key, date: d, before, paid: amount > 0 && before >= amount - 0.005, days: Math.abs(daysBetween(when, d)) };
  });
}

// The due date to pre-select: the closest unpaid one, else the closest.
export function bestDueDate(s, itemId, t) {
  const list = dueDates(s, itemId, t);
  const pick = (l) => [...l].sort((a, b) => a.days - b.days)[0];
  return (pick(list.filter((d) => !d.paid)) || pick(list))?.key || null;
}

// Set (or clear) the link on a transaction for a category. linkId '' clears it.
export function applyLink(s, t, cat, linkId, dueDate) {
  Object.assign(t, { recurringId: null, dueDate: null, dueDates: null, cardId: null, rentMonth: null });
  if (t.debtFromLink) { t.debtId = null; t.debtFromLink = false; }
  if (!linkable(cat) || !linkId) return;
  if (cat === 'debt') {
    const opt = linkOptions(s, 'debt', t).find((o) => o.id === linkId);
    if (!opt) return;
    if (opt.card) t.cardId = linkId;
    else Object.assign(t, { debtId: linkId, debtFromLink: true });
    return;
  }
  const item = s.recurring.find((r) => r.id === linkId);
  if (!item) return;
  t.recurringId = item.id;
  // dueDate may be one date or a list (one payment covering several dates, e.g. two weeks of rent).
  const picked = (Array.isArray(dueDate) ? dueDate : dueDate ? [dueDate] : []).slice().sort();
  t.dueDate = picked[0] || bestDueDate(s, item.id, t);
  if (picked.length > 1) t.dueDates = picked;
  // A bill that pays down a debt (car payment -> car loan) pays it down here too.
  if (item.debtId) Object.assign(t, { debtId: item.debtId, debtFromLink: true });
}

const catOfKind = (kind) => (kind === 'subscription' ? 'subscriptions' : 'bills');

// A guess for an import: which bill, subscription or debt it paid. In order:
// 1. what earlier payments to the same store were for,
// 2. a bill, subscription, debt or card whose whole name appears in the description,
// 3. one that shares a word (4+ letters) with the description,
// 4. the only bill or subscription with exactly this amount.
// onlyCat limits the guess to one category ('bills', 'subscriptions' or 'debt').
export function suggestLink(s, t, onlyCat = null) {
  if (t.type !== 'expense') return null;
  const ok = (cat) => !onlyCat || cat === onlyCat;
  const recs = s.recurring.filter((r) => r.kind !== 'income' && r.active !== false && ok(catOfKind(r.kind)));
  const debts = ok('debt') ? linkOptions(s, 'debt', t) : [];
  const fromRec = (r) => r && { cat: catOfKind(r.kind), id: r.id };

  const key = storeKey(t.payee);
  const prev = [...s.transactions].reverse().find((x) => storeKey(x.payee) === key
    && (x.recurringId || x.debtId || (x.type === 'transfer' && x.imported && x.toAccountId)));
  if (prev) {
    if (prev.recurringId) { const r = recs.find((y) => y.id === prev.recurringId); if (r) return fromRec(r); }
    const d = debts.find((y) => y.id === (prev.debtId || prev.toAccountId));
    if (d) return { cat: 'debt', id: d.id };
  }

  const text = ` ${norm(`${t.payee} ${t.raw || ''}`)} `;
  const named = (name) => { const n = norm(name); return n.length >= 3 && text.includes(` ${n}`); };
  const r1 = recs.find((r) => named(r.name));
  if (r1) return fromRec(r1);
  const d1 = debts.find((d) => named(d.name));
  if (d1) return { cat: 'debt', id: d1.id };

  const words = (v) => norm(v).split(' ').filter((w) => w.length >= 4 && !['payment', 'bill', 'card', 'autopay', 'monthly', 'online', 'purchase'].includes(w));
  const mine = new Set(words(`${t.payee} ${t.raw || ''}`));
  const shares = (name) => words(name).some((w) => mine.has(w));
  const r2 = recs.find((r) => shares(r.name));
  if (r2) return fromRec(r2);
  const d2 = debts.find((d) => shares(d.name));
  if (d2) return { cat: 'debt', id: d2.id };

  const same = recs.filter((r) => Math.abs((Number(r.amount) || 0) - t.amount) < 0.005);
  if (same.length === 1) return fromRec(same[0]);
  return null;
}

// Pre-select the category and the bill, subscription or debt a payment looks like
// (shown with "Check this"). A category from your own rule is kept.
export function autoLink(s, t) {
  if (t.type !== 'expense' || linkOf(t)) return;
  const sure = t.guess === 'rule' || t.guess === 'history';
  let g = suggestLink(s, t);
  if (g && sure && g.cat !== t.category) g = null;
  if (!g && linkable(t.category)) g = suggestLink(s, t, t.category);
  if (!g) return;
  t.category = g.cat;
  applyLink(s, t, g.cat, g.id, null);
  if (!sure) t.guess = 'keyword';
}

// A new bill or subscription made from a payment ("+ Add Netflix as a subscription").
// Monthly on the payment's day; it counts from the payment's month.
export function recurringFromPayment(t, cat, id) {
  const d = parseDate(t.date);
  return {
    id, kind: LINK_KINDS[cat], name: t.payee || 'New bill', amount: t.amount, frequency: 'monthly',
    dueDay: d.getDate(), weekday: d.getDay(), month: d.getMonth() + 1, anchorDate: t.date,
    accountId: t.accountId, source: null, debtId: null, autopay: false, autopayFrom: null, active: true, note: '',
    createdAt: new Date(d.getFullYear(), d.getMonth(), 1).toISOString(),
  };
}

// When imports are uploaded: a payment to a credit card becomes a transfer onto the card.
export function finalizeLinked(t) {
  const out = { ...t, review: false };
  delete out.debtFromLink;
  if (out.cardId && out.type === 'expense') {
    Object.assign(out, { type: 'transfer', toAccountId: out.cardId, category: null, splits: null });
  }
  delete out.cardId;
  return out;
}
