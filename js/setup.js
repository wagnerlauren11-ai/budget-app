// Merges a setup file (names only) into the app without touching anything already there.
import { uid } from './utils.js';
import { nextColorSlot } from './timecalc.js';

export function mergeSetup(store, data) {
  if (!data || data.app !== 'budget-app-setup') throw new Error('This is not a Budget setup file.');
  let added = 0;
  const now = new Date().toISOString();
  store.update((st) => {
    const find = (list, name) => list.find((x) => x.name.trim().toLowerCase() === String(name).trim().toLowerCase());
    if (data.settings) {
      if (data.settings.weekStart != null) st.settings.weekStart = data.settings.weekStart;
      if ('transferDay' in data.settings) st.settings.transferDay = data.settings.transferDay;
    }
    for (const a of data.accounts || []) {
      if (find(st.accounts, a.name)) continue;
      st.accounts.push({ id: uid(), name: a.name, type: a.type || 'checking', last4: '', startingBalance: 0, creditLimit: null, apr: null, minPayment: null, dueDay: null, note: '', archived: false, createdAt: now });
      added++;
    }
    const acctId = (name) => (name ? find(st.accounts, name)?.id || null : null);
    for (const name of data.incomeSources || []) {
      if (find(st.incomeSources, name)) continue;
      st.incomeSources.push({ id: uid(), name });
      added++;
    }
    for (const p of data.projects || []) {
      const existing = find(st.projects, p.name);
      if (existing) {
        if (p.countsTowardGoal === false) existing.countsTowardGoal = false;
        if (p.payAccount && !existing.payAccountId) {
          existing.payAccountId = acctId(p.payAccount);
          existing.payFrom = now;
        }
        continue;
      }
      st.projects.push({
        id: uid(), name: p.name, rate: 0, colorSlot: nextColorSlot(st.projects), countsTowardGoal: p.countsTowardGoal !== false,
        payAccountId: acctId(p.payAccount), payFrom: p.payAccount ? now : null, archived: false, createdAt: now,
      });
      added++;
    }
    for (const name of data.categories || []) {
      if (find(st.categories, name)) continue;
      const firstAuto = st.categories.findIndex((x) => x.auto);
      st.categories.splice(firstAuto < 0 ? st.categories.length : firstAuto, 0, { id: uid(), name });
      added++;
    }
    for (const d of data.debts || []) {
      if (find(st.debts, d.name)) continue;
      st.debts.push({ id: uid(), name: d.name, kind: d.kind || 'other', startingBalance: 0, apr: null, minPayment: null, dueDay: null, agency: '', paymentPlan: false, note: '', archived: false, createdAt: now });
      added++;
    }
    for (const r of data.recurring || []) {
      if (find(st.recurring, r.name)) continue;
      st.recurring.push({
        id: uid(), kind: r.kind || 'bill', name: r.name, amount: 0, frequency: r.frequency || 'monthly', dueDay: r.dueDay || 1,
        weekday: 5, month: 1, anchorDate: null, accountId: acctId(r.account), source: r.source ? find(st.incomeSources, r.source)?.id || null : null,
        debtId: r.debt ? find(st.debts, r.debt)?.id || null : null, autopay: false, autopayFrom: null, active: r.active !== false, note: r.note || '', createdAt: now,
      });
      added++;
    }
    for (const g of data.savingsGoals || []) {
      if (find(st.savingsGoals, g.name)) continue;
      st.savingsGoals.push({ id: uid(), name: g.name, target: 0, targetDate: null, accountId: st.accounts.find((a) => a.type === 'savings')?.id || null, startingSaved: 0, createdAt: now });
      added++;
    }
  });
  return added;
}
