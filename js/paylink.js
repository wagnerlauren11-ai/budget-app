// Imported payments for a specific bill, subscription or debt.
// Picking Bills, Subscriptions or Debt payments in Review shows a list of your bills,
// subscriptions or debts; the payment then counts for that bill's due date (no "Has this
// payment been completed?" question) or pays down that debt, once the imports are uploaded.
import { occurrences, monthRange, monthKey, parseDate, round2, daysBetween } from './finance.js';
import { planCandidates } from './plans.js';
import { dayKey } from './dates.js';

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
    .filter((x) => x.id !== skipId && x.recurringId === itemId && x.dueDate === key)
    .reduce((a, x) => a + (Number(x.amount) || 0), 0));
}

// Due dates of a bill or subscription around the payment, with paid status.
export function dueDates(s, itemId, t) {
  const item = s.recurring.find((r) => r.id === itemId);
  if (!item) return [];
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
  Object.assign(t, { recurringId: null, dueDate: null, cardId: null });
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
  t.dueDate = dueDate || bestDueDate(s, item.id, t);
  // A bill that pays down a debt (car payment -> car loan) pays it down here too.
  if (item.debtId) Object.assign(t, { debtId: item.debtId, debtFromLink: true });
}

// A guess for a new import: a bill, subscription or debt whose name appears in the description,
// or (for bills and subscriptions) the only one with exactly this amount.
export function suggestLink(s, t) {
  if (t.type !== 'expense') return null;
  const text = ` ${norm(`${t.payee} ${t.raw || ''}`)} `;
  const named = (name) => {
    const n = norm(name);
    return n.length >= 3 && text.includes(` ${n}`);
  };
  const recs = s.recurring.filter((r) => r.kind !== 'income' && r.active !== false);
  const byName = recs.find((r) => named(r.name));
  if (byName) return { cat: byName.kind === 'subscription' ? 'subscriptions' : 'bills', id: byName.id };
  const debt = linkOptions(s, 'debt', t).find((d) => named(d.name));
  if (debt) return { cat: 'debt', id: debt.id };
  const same = recs.filter((r) => Math.abs((Number(r.amount) || 0) - t.amount) < 0.005);
  if (same.length === 1) return { cat: same[0].kind === 'subscription' ? 'subscriptions' : 'bills', id: same[0].id };
  return null;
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
