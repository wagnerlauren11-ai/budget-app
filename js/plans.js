// Debt payoff plans: which debts are in a plan, how much to pay each month, and progress this month.
import { allDebts, cardApr, payoffPlan, monthRange, monthKey, parseDate, round2 } from './finance.js';
import { inRange } from './dates.js';

// Months from now until the first day of a 'YYYY-MM' month (at least 1).
export function monthsUntil(ym) {
  if (!ym) return 0;
  const [y, m] = ym.split('-').map(Number);
  const now = new Date();
  return Math.max(1, (y - now.getFullYear()) * 12 + (m - 1 - now.getMonth()));
}

// What has been paid toward one debt (card or other debt) in a date range.
// Card: transfers onto the card. Other debts: expenses marked as paying that debt.
export function paidToward(s, debtId, range) {
  let v = 0;
  for (const t of s.transactions) {
    if (!inRange(parseDate(t.date), range)) continue;
    if (t.type === 'transfer' && t.toAccountId === debtId) v += t.amount;
    else if (t.type === 'expense' && t.debtId === debtId) v += t.amount;
  }
  return round2(v);
}

// Every card and debt that can go in a plan (including ones already paid off, so a plan keeps its list).
export function planCandidates(s) {
  const owed = new Map(allDebts(s).map((d) => [d.id, d]));
  const cards = s.accounts.filter((a) => a.type === 'credit' && !a.archived).map((a) => owed.get(a.id) || { id: a.id, name: a.name, kind: 'card', balance: 0, apr: cardApr(a), min: Number(a.minPayment) || 0 });
  const others = s.debts.filter((d) => !d.archived).map((d) => owed.get(d.id) || { id: d.id, name: d.name, kind: d.kind, balance: 0, apr: Number(d.apr) || 0, min: Number(d.minPayment) || 0 });
  return [...cards, ...others].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
}

// The debts in a plan with balances > 0. ids null = everything.
export function planDebts(s, ids, { asOfMonthStart = false } = {}) {
  const range = monthRange(monthKey(new Date()));
  return allDebts(s)
    .concat(asOfMonthStart ? planCandidates(s).filter((d) => d.balance <= 0.005) : [])
    .filter((d) => !ids || ids.includes(d.id))
    .map((d) => (asOfMonthStart ? { ...d, balance: round2(d.balance + paidToward(s, d.id, range)) } : d))
    .filter((d) => d.balance > 0.005);
}

// Smallest monthly amount that pays everything off within `months` months.
export function monthlyForMonths(debts, months, strategy) {
  if (!debts.length) return 0;
  const minTotal = debts.reduce((a, d) => a + d.min, 0);
  const total = debts.reduce((a, d) => a + d.balance, 0);
  if (payoffPlan(debts, minTotal, strategy).months <= months && minTotal > 0) return round2(minTotal);
  let lo = minTotal;
  let hi = Math.max(total * 2, minTotal + 1);
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (payoffPlan(debts, mid, strategy).months <= months) hi = mid; else lo = mid;
  }
  return Math.ceil(hi); // whole dollars are easier to plan around
}

// Monthly target for a saved plan. Date plans are worked out from balances at the start of this month,
// so the target doesn't shrink as you make this month's payments.
export function planTarget(s, plan) {
  if (plan.mode === 'date') {
    const debts = planDebts(s, plan.debtIds, { asOfMonthStart: true });
    return monthlyForMonths(debts, monthsUntil(plan.targetDate), plan.strategy);
  }
  return Number(plan.monthly) || 0;
}

// Progress for a saved plan in a given month.
export function planProgress(s, plan, mKey = monthKey(new Date())) {
  const range = monthRange(mKey);
  const target = round2(planTarget(s, plan));
  const paid = round2((plan.debtIds || []).reduce((a, id) => a + paidToward(s, id, range), 0));
  const debts = planDebts(s, plan.debtIds);
  const owed = round2(debts.reduce((a, d) => a + d.balance, 0));
  const projection = debts.length ? payoffPlan(debts, Math.max(target, debts.reduce((a, d) => a + d.min, 0)), plan.strategy) : { months: 0, stuck: false };
  return {
    target, paid,
    left: round2(Math.max(0, target - paid)),
    reached: target > 0 && paid >= target - 0.005,
    owed,
    months: projection.months,
    stuck: projection.stuck,
  };
}

export function debtNames(s, ids) {
  const all = planCandidates(s);
  return (ids || []).map((id) => all.find((d) => d.id === id)?.name).filter(Boolean);
}
