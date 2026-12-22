// Money math shared by every page. Pure functions of the saved state.
import { inRange, dayKey, addDays, startOfDay, startOfWeek } from './dates.js';
import { expenseParts } from './categorize.js';
import { countsAsIncome, isGroceryMoneySource, keptShare, incomeParts } from './refunds.js';
import { totals } from './earnings.js';
import { planTarget, paidToward } from './plans.js';

export const round2 = (n) => Math.round((n || 0) * 100) / 100;
const pad = (n) => String(n).padStart(2, '0');

// ---------- Months & dates ----------
export const monthKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
export function monthRange(key) {
  const [y, m] = key.split('-').map(Number);
  return { start: new Date(y, m - 1, 1), end: new Date(y, m, 1) };
}
export function shiftMonth(key, n) {
  const [y, m] = key.split('-').map(Number);
  return monthKey(new Date(y, m - 1 + n, 1));
}
export const monthLabel = (key, opts = { month: 'long', year: 'numeric' }) => monthRange(key).start.toLocaleDateString(undefined, opts);
export function parseDate(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, m - 1, d);
}
export const today = () => dayKey(new Date());
export const daysBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / 86400000);

// ---------- Accounts ----------
export const ACCOUNT_TYPES = {
  checking: 'Checking / debit',
  savings: 'Savings',
  credit: 'Credit card',
};

// Net money flowing into an account from transactions and linked job earnings.
export function accountFlow(s, accountId) {
  let v = 0;
  for (const t of s.transactions) {
    if (t.type === 'expense' && t.accountId === accountId) v -= t.amount;
    else if (t.type === 'income' && t.accountId === accountId) v += t.amount;
    else if (t.type === 'transfer') {
      if (t.accountId === accountId) v -= t.amount;
      if (t.toAccountId === accountId) v += t.amount;
    }
  }
  return v;
}

// Checking/savings: money in the account. Credit card: amount used (owed).
export function balance(s, a) {
  const f = accountFlow(s, a.id);
  return round2(a.type === 'credit' ? (a.startingBalance || 0) - f : (a.startingBalance || 0) + f);
}

// Work backward from the balance the person types in.
export function startingBalanceFor(s, a, current) {
  const f = accountFlow(s, a.id);
  return round2(a.type === 'credit' ? current + f : current - f);
}

// Credit cards, highest amount used first.
export function cardsByUsed(s, list = s.accounts) {
  return list.filter((a) => a.type === 'credit' && !a.archived)
    .map((a) => ({ a, used: balance(s, a) }))
    .sort((x, y) => y.used - x.used || x.a.name.localeCompare(y.a.name))
    .map((x) => x.a);
}

export function creditSummary(s) {
  const cards = cardsByUsed(s);
  let used = 0;
  let limit = 0;
  for (const c of cards) {
    used += Math.max(0, balance(s, c));
    limit += Number(c.creditLimit) || 0;
  }
  return { cards, used: round2(used), limit: round2(limit), available: round2(Math.max(0, limit - used)), utilization: limit ? used / limit : 0 };
}

// ---------- Debts (non-credit-card) ----------
export const DEBT_KINDS = {
  loan: 'Loan',
  medical: 'Medical',
  collection: 'Collections',
  tax: 'Taxes',
  personal: 'Personal loan',
  other: 'Other',
};

export function debtPaid(s, d) {
  return s.transactions.reduce((a, t) => a + (t.debtId === d.id && t.type === 'expense' ? t.amount : 0), 0);
}
export const debtBalance = (s, d) => round2((d.startingBalance || 0) - debtPaid(s, d));
export const debtStartFor = (s, d, current) => round2(current + debtPaid(s, d));

export function totalDebt(s) {
  const cards = creditSummary(s).used;
  const other = s.debts.filter((d) => !d.archived).reduce((a, d) => a + Math.max(0, debtBalance(s, d)), 0);
  return { cards, other: round2(other), total: round2(cards + other) };
}

// Everything owed, in one shape, for the payoff plan.
// A card's monthly periodic rate, when entered, is what's charged each month; otherwise the APR.
export const cardApr = (a) => (Number(a.monthlyRate) ? Number(a.monthlyRate) * 12 : Number(a.apr) || 0);

export function allDebts(s) {
  const cards = s.accounts.filter((a) => a.type === 'credit' && !a.archived).map((a) => ({
    id: a.id, name: a.name, kind: 'card', balance: Math.max(0, balance(s, a)), apr: cardApr(a), min: Number(a.minPayment) || 0, fee: Number(a.monthlyFee) || 0,
  }));
  const others = s.debts.filter((d) => !d.archived).map((d) => ({
    id: d.id, name: d.name, kind: d.kind, balance: Math.max(0, debtBalance(s, d)), apr: Number(d.apr) || 0, min: Number(d.minPayment) || 0,
  }));
  return [...cards, ...others].filter((d) => d.balance > 0.005);
}

// ---------- Recurring bills, subscriptions, scheduled income ----------
export const FREQUENCIES = { monthly: 'Monthly', weekly: 'Weekly', biweekly: 'Every 2 weeks', yearly: 'Yearly' };
export const RECURRING_KINDS = { bill: 'Bill', subscription: 'Subscription', income: 'Scheduled income' };

export function occurrences(item, range) {
  const out = [];
  if (item.active === false) return out;
  const f = item.frequency || 'monthly';
  if (f === 'monthly' || f === 'yearly') {
    for (let d = new Date(range.start.getFullYear(), range.start.getMonth(), 1); d < range.end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      if (f === 'yearly' && d.getMonth() + 1 !== Number(item.month || 1)) continue;
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      const o = new Date(d.getFullYear(), d.getMonth(), Math.min(Number(item.dueDay) || 1, last));
      if (inRange(o, range)) out.push(o);
    }
    return out;
  }
  let first;
  if (f === 'weekly') {
    first = addDays(range.start, ((Number(item.weekday) || 0) - range.start.getDay() + 7) % 7);
  } else {
    const anchor = parseDate(item.anchorDate || dayKey(range.start));
    first = addDays(anchor, Math.ceil(daysBetween(anchor, range.start) / 14) * 14);
  }
  for (let d = first; d < range.end; d = addDays(d, f === 'weekly' ? 7 : 14)) if (d >= range.start) out.push(d);
  return out;
}

export function monthlyCost(item) {
  const a = Number(item.amount) || 0;
  return { monthly: a, weekly: (a * 52) / 12, biweekly: (a * 26) / 12, yearly: a / 12 }[item.frequency || 'monthly'];
}

// One payment can cover several due dates (t.dueDates, e.g. $410 for two $205 weeks); it counts equally toward each.
export const coveredDates = (t) => (Array.isArray(t.dueDates) && t.dueDates.length ? t.dueDates : t.dueDate ? [t.dueDate] : []);
export const shareFor = (t, key) => { const c = coveredDates(t); return c.includes(key) ? (Number(t.amount) || 0) / c.length : 0; };

// Rent is paid in pieces: one total a month, due by the end of it. Payments fill the oldest unpaid month
// first, and anything extra rolls into the next.
export const isRunning = (item) => item?.kind === 'bill' && (item.frequency || 'monthly') === 'monthly' && /\brent\b/i.test(item.name || '');
export const nextMonth = (mk) => { const [y, m] = mk.split('-').map(Number); return monthKey(new Date(y, m, 1)); };
export function runningMonths(item, payments) {
  const total = Number(item.amount) || 0;
  const mine = payments.filter((t) => t.recurringId === item.id);
  const monthOf = (t) => String(t.dueDate || t.date).slice(0, 7);
  const added = item.createdAt ? monthKey(new Date(item.createdAt)) : null;
  // An earlier payment (like one from last month's bank statement) starts the count earlier.
  const start = [item.runningFrom || added, mine.map(monthOf).sort()[0]].filter(Boolean).sort()[0] || monthKey(new Date());
  const paid = new Map();
  const parts = new Map(); // month -> the payments counted toward it
  const pour = (t, from) => {
    let mk = from;
    let rest = Number(t.amount) || 0;
    while (total > 0 && rest > 0.005) {
      const room = round2(total - (paid.get(mk) || 0));
      if (room <= 0.005) { mk = nextMonth(mk); continue; }
      const put = Math.min(room, rest);
      paid.set(mk, round2((paid.get(mk) || 0) + put));
      parts.set(mk, [...(parts.get(mk) || []), { t, amount: put }]);
      rest = round2(rest - put);
    }
    return mk;
  };
  // A month you chose yourself (t.rentMonth) is filled first; the rest fill the oldest unpaid months.
  const byDate = [...mine].sort((a, b) => a.date.localeCompare(b.date));
  for (const t of byDate.filter((x) => x.rentMonth)) pour(t, t.rentMonth);
  let mk = start;
  for (const t of byDate.filter((x) => !x.rentMonth)) mk = pour(t, mk);
  while (total > 0 && (paid.get(mk) || 0) >= total - 0.005) mk = nextMonth(mk);
  return { paid, parts, start, open: mk, left: round2(total - (paid.get(mk) || 0)), after: nextMonth(mk) };
}

// What has been paid toward one due date of a bill, subscription or scheduled income.
export function paidSoFar(s, item, date) {
  const k = dayKey(date);
  if (isRunning(item)) return runningMonths(item, s.transactions).paid.get(k.slice(0, 7)) || 0;
  return round2(s.transactions.filter((t) => t.recurringId === item.id).reduce((a, t) => a + shareFor(t, k), 0));
}
// The payment for a due date, or nothing. A bill or subscription only counts as paid once its
// payments for that date add up to at least its amount; scheduled income counts when anything arrives.
export function paymentFor(s, item, date) {
  const k = dayKey(date);
  if (isRunning(item)) {
    const total = paidSoFar(s, item, date);
    const last = [...s.transactions].reverse().find((t) => t.recurringId === item.id);
    return last && total >= (Number(item.amount) || 0) - 0.005 ? { ...last, amount: total } : undefined;
  }
  const list = s.transactions.filter((t) => t.recurringId === item.id && coveredDates(t).includes(k));
  if (!list.length) return undefined;
  const total = round2(list.reduce((a, t) => a + shareFor(t, k), 0));
  if (item.kind !== 'income' && total < (Number(item.amount) || 0) - 0.005) return undefined;
  return list.length === 1 && coveredDates(list[0]).length === 1 ? list[0] : { ...list[0], amount: total };
}

// All occurrences in a range with their paid status, sorted by date.
export function schedule(s, range, kinds) {
  const now = startOfDay(new Date());
  const list = [];
  for (const item of s.recurring) {
    if (kinds && !kinds.includes(item.kind)) continue;
    if (!(Number(item.amount) > 0)) continue; // not set up yet
    // Nothing is owed from before the month the item was added.
    const since = item.createdAt ? new Date(new Date(item.createdAt).getFullYear(), new Date(item.createdAt).getMonth(), 1) : null;
    for (const date of occurrences(item, range)) {
      if (since && date < since) continue;
      const paid = paymentFor(s, item, date);
      const part = paid ? 0 : paidSoFar(s, item, date);
      const days = daysBetween(now, date);
      let status = 'upcoming';
      if (paid) status = 'paid';
      else if (days < 0) status = 'overdue';
      else if (days <= 3) status = 'soon';
      list.push({ item, date, paid, part, status, days });
    }
  }
  return list.sort((a, b) => a.date - b.date || a.item.name.localeCompare(b.item.name));
}

// ---------- Budgets ----------
export function budgetFor(s, catId, mKey) {
  let amount = 0;
  for (const e of s.budgetHistory[catId] || []) if (e.from <= mKey) amount = e.amount;
  return amount;
}

export function setBudget(st, catId, mKey, amount) {
  const h = (st.budgetHistory[catId] || []).filter((e) => e.from < mKey);
  h.push({ from: mKey, amount });
  st.budgetHistory[catId] = h.sort((a, b) => a.from.localeCompare(b.from));
}

const accountType = (s, id) => s.accounts.find((a) => a.id === id)?.type;

// Grocery Money (an income source with "grocer" in its name) isn't income: it's taken out of what you spent on
// groceries in the same week or month, not linked to any one purchase.
const groceryCategory = (s) => (s.categories || []).find((c) => c.id === 'groceries') || (s.categories || []).find((c) => /grocer/i.test(c.name));
export function groceryFigures(s, range) {
  const cat = groceryCategory(s);
  let spent = 0;
  let received = 0;
  const deposits = [];
  for (const t of s.transactions) {
    if (!inRange(parseDate(t.date), range)) continue;
    if (t.type === 'expense' && cat) {
      const k = keptShare(s, t);
      for (const p of expenseParts(t)) if (p.category === cat.id) spent += p.amount * k;
    } else if (t.type === 'income') {
      const mine = incomeParts(t).reduce((a, p) => a + (isGroceryMoneySource(s, p.source) ? p.amount : 0), 0);
      if (mine > 0) {
        received += mine;
        deposits.push({ ...t, amount: round2(mine) });
      }
    }
  }
  const credit = Math.min(received, spent);
  return { catId: cat?.id || null, spent: round2(spent), received: round2(received), credit: round2(credit), net: round2(spent - credit), deposits };
}

export function spendingByCategory(s, range) {
  const spent = {};
  const add = (k, v) => { spent[k] = (spent[k] || 0) + v; };
  for (const t of s.transactions) {
    if (!inRange(parseDate(t.date), range)) continue;
    if (t.type === 'expense') { const k = keptShare(s, t); for (const p of expenseParts(t)) add(p.category, p.amount * k); }
    else if (t.type === 'transfer') {
      const to = accountType(s, t.toAccountId);
      if (to === 'credit') add('debt', t.amount);
      else if (to === 'savings') add('savings', t.amount);
    }
  }
  const g = groceryFigures(s, range);
  if (g.catId && g.received) spent[g.catId] = g.net;
  return spent;
}

// Budget rows for a month, including the automatic ones.
export function budgetRows(s, mKey) {
  const range = monthRange(mKey);
  const spent = spendingByCategory(s, range);
  const sched = schedule(s, range, ['bill', 'subscription']);
  const linkedDebts = new Set(s.recurring.filter((r) => r.debtId).map((r) => r.debtId));
  const autoBudget = {
    bills: sched.filter((o) => o.item.kind === 'bill').reduce((a, o) => a + (Number(o.item.amount) || 0), 0),
    subscriptions: sched.filter((o) => o.item.kind === 'subscription').reduce((a, o) => a + (Number(o.item.amount) || 0), 0),
    debt: allDebts(s).filter((d) => !linkedDebts.has(d.id)).reduce((a, d) => a + Math.min(d.min, d.balance), 0),
  };
  return s.categories
    .filter((c) => !c.archived || spent[c.id])
    .map((c) => {
      const budget = c.auto && c.auto !== 'savings' ? autoBudget[c.auto] : budgetFor(s, c.id, mKey);
      return { cat: c, budget: round2(budget), spent: round2(spent[c.id] || 0) };
    });
}

// ---------- Income ----------
export function manualIncome(s, range) {
  return round2(s.transactions.reduce((a, t) => a + (inRange(parseDate(t.date), range) ? incomeParts(t).reduce((b, p) => b + (countsAsIncome(s, p.source) ? p.amount : 0), 0) : 0), 0));
}

// ---------- Monthly earnings goal ----------
const EXTRA_TIER = 1000;

/*
  Three monthly earning tiers:
    1. your whole budget for the month
    2. the budget plus your debt pay-down goal (saved payoff plans). Payments the budget already holds
       (the Debt payments line, and bills linked to a planned debt) are swapped for the goal, not added twice.
    3. tier 2 plus $1,000
*/
export function goalTiers(s, mKey) {
  const rows = budgetRows(s, mKey);
  const budget = round2(rows.reduce((a, r) => a + r.budget, 0));
  const debts = new Set();
  let payDown = 0;
  // Two saved plans for the same debt are alternatives: only the newest counts.
  for (const p of [...(s.debtPlans || [])].reverse()) {
    if ((p.debtIds || []).some((id) => debts.has(id))) continue;
    for (const id of p.debtIds || []) debts.add(id);
    payDown += planTarget(s, p);
  }
  payDown = round2(payDown);
  const linked = schedule(s, monthRange(mKey), ['bill', 'subscription'])
    .filter((o) => debts.has(o.item.debtId)).reduce((a, o) => a + (Number(o.item.amount) || 0), 0);
  const inBudget = payDown ? rows.filter((r) => r.cat.auto === 'debt').reduce((a, r) => a + r.budget, 0) + linked : 0;
  const second = round2(budget + Math.max(0, payDown - inBudget));
  // What actually went to the planned debts this month. Money spent elsewhere doesn't count.
  const paid = round2([...debts].reduce((a, id) => a + paidToward(s, id, monthRange(mKey)), 0));
  return { budget, payDown, paid, amounts: [budget, second, round2(second + EXTRA_TIER)] };
}

// How much is still missing for each tier. Tiers 2 and 3 also wait until the pay-down goal is really paid.
export function tierLeft(tiers, earned) {
  const unpaid = Math.max(0, tiers.payDown - tiers.paid);
  return tiers.amounts.map((a, i) => round2(Math.max(0, a - earned, i ? unpaid : 0)));
}

/*
  Weekly goal = what's left of the monthly goal, split across the rest of the month by days.
  Recalculated as each week ends using what was actually earned.
*/
export function goalPlan(s, mKey, now = new Date()) {
  const mr = monthRange(mKey);
  // The weekly goal aims at the first tier this month's earnings haven't reached yet.
  const tiers = goalTiers(s, mKey);
  const made = totals(s.earnings, mr).earned;
  let tier = tiers.amounts.findIndex((a) => made < a - 0.005);
  if (tier < 0) tier = tiers.amounts.length - 1;
  const goal = tiers.budget || tiers.payDown ? tiers.amounts[tier] : 0; // nothing to aim at until there is a budget
  const ws = s.settings.weekStart;
  const goalEarned = (r) => totals(s.earnings, r).earned; // uploaded earnings, not accounts
  const weeks = [];
  for (let d = mr.start; d < mr.end;) {
    let end = addDays(startOfWeek(d, ws), 7);
    if (end > mr.end) end = mr.end;
    weeks.push({ start: d, end, days: daysBetween(d, end) });
    d = end;
  }
  const t = startOfDay(now);
  let remaining = goal;
  let daysLeft = daysBetween(mr.start, mr.end);
  let projected = null;
  for (const w of weeks) {
    w.status = w.end <= t ? 'past' : w.start <= t ? 'current' : 'future';
    w.earned = round2(goalEarned(w));
    if (w.status === 'future') continue;
    w.goal = round2(daysLeft > 0 ? (Math.max(0, remaining) * w.days) / daysLeft : 0);
    remaining -= w.earned;
    daysLeft -= w.days;
    if (w.status === 'current') projected = remaining + w.earned - Math.max(w.goal, w.earned);
  }
  const futureRemaining = Math.max(0, projected ?? remaining);
  const futureDays = weeks.filter((w) => w.status === 'future').reduce((a, w) => a + w.days, 0);
  for (const w of weeks) if (w.status === 'future') w.goal = round2(futureDays ? (futureRemaining * w.days) / futureDays : 0);

  const earned = round2(weeks.reduce((a, w) => a + w.earned, 0));
  return {
    goal,
    tier,
    tiers,
    weeks,
    earned,
    remaining: round2(Math.max(0, goal - earned)),
    current: weeks.find((w) => w.status === 'current') || null,
  };
}

// ---------- Savings goals ----------
export function goalSaved(s, g) {
  let v = Number(g.startingSaved) || 0;
  for (const t of s.transactions) {
    if (t.goalId !== g.id || t.type !== 'transfer') continue;
    if (accountType(s, t.toAccountId) === 'savings') v += t.amount;
    else v -= t.amount;
  }
  return round2(v);
}

export function goalStatus(s, g, now = new Date()) {
  const saved = goalSaved(s, g);
  const target = Number(g.target) || 0;
  const left = Math.max(0, target - saved);
  let perMonth = null;
  let onTrack = true;
  if (g.targetDate && left > 0) {
    const end = parseDate(g.targetDate);
    const months = Math.max(1, (end.getFullYear() - now.getFullYear()) * 12 + end.getMonth() - now.getMonth());
    perMonth = left / months;
    const startT = g.createdAt ? Date.parse(g.createdAt) : now.getTime();
    const span = end.getTime() - startT;
    const expected = span > 0 ? target * Math.min(1, (now.getTime() - startT) / span) : target;
    onTrack = saved + 0.005 >= expected - target * 0.05;
    if (end < now) onTrack = false;
  }
  return { saved, target, left: round2(left), perMonth: perMonth == null ? null : round2(perMonth), pct: target ? Math.min(1, saved / target) : 0, onTrack, done: target > 0 && saved >= target };
}

// ---------- Debt payoff plan ----------
export function payoffPlan(debts, monthlyBudget, strategy = 'avalanche') {
  const list = debts.map((d) => ({ ...d, bal: d.balance, interest: 0, paidOffMonth: null, firstPayment: 0 }));
  const minTotal = list.reduce((a, d) => a + d.min, 0);
  const order = [...list].sort(strategy === 'avalanche'
    ? (a, b) => b.apr - a.apr || a.bal - b.bal
    : (a, b) => a.bal - b.bal || b.apr - a.apr);
  const timeline = [list.reduce((a, d) => a + d.bal, 0)];
  let month = 0;
  let totalInterest = 0;
  let totalFees = 0;
  while (list.some((d) => d.bal > 0.005) && month < 600) {
    month++;
    for (const d of list) {
      if (d.bal <= 0.005) continue;
      const i = (d.bal * d.apr) / 100 / 12;
      d.bal += i;
      d.interest += i;
      totalInterest += i;
      // A card's monthly fee is added for as long as it still has a balance.
      d.bal += d.fee || 0;
      totalFees += d.fee || 0;
    }
    let pool = monthlyBudget;
    for (const d of list) {
      if (d.bal <= 0.005) continue;
      const pay = Math.min(d.bal, d.min);
      d.bal -= pay;
      pool -= pay;
      if (month === 1) d.firstPayment += pay;
    }
    pool = Math.max(0, pool);
    for (const d of order) {
      if (pool <= 0) break;
      if (d.bal <= 0.005) continue;
      const pay = Math.min(d.bal, pool);
      d.bal -= pay;
      pool -= pay;
      if (month === 1) d.firstPayment += pay;
    }
    for (const d of list) if (d.bal <= 0.005 && d.paidOffMonth == null) d.paidOffMonth = month;
    timeline.push(list.reduce((a, d) => a + Math.max(0, d.bal), 0));
  }
  return {
    months: month,
    stuck: month >= 600,
    totalInterest: round2(totalInterest),
    totalFees: round2(totalFees),
    minTotal: round2(minTotal),
    order: order.map((d) => list.find((x) => x.id === d.id)),
    timeline,
  };
}

// ---------- Money left this month ----------
export function moneyLeft(s, mKey) {
  const range = monthRange(mKey);
  const manual = manualIncome(s, range);
  const expected = schedule(s, range, ['income']).filter((o) => !o.paid).reduce((a, o) => a + (Number(o.item.amount) || 0), 0);
  const income = manual + expected;
  const rows = budgetRows(s, mKey);
  let planned = 0;
  for (const r of rows) planned += Math.max(r.budget, r.spent);
  return {
    income: round2(income),
    earned: manual,
    expected: round2(expected),
    planned: round2(planned),
    left: round2(income - planned),
  };
}

