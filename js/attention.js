// "Needs attention" helpers:
//  - which boxes are still empty on an item, and reminders to fill them in
//  - opening the exact form and highlighting the boxes that need filling
//  - "Has this payment been completed?" for bills and subscriptions
import { openDialog, highlightNext } from './dialog.js';
import { uid, money, escapeHtml, toast } from './utils.js';
import { addDays, startOfDay, dayKey, shortDate } from './dates.js';
import { schedule, parseDate, isRunning, paidSoFar, round2 } from './finance.js';
import { openTransactionDialog } from './txdialog.js';

// ---------- Which boxes matter for each kind of item ----------
// [field name in the form, label, test for "empty"]
const blankNum = (v) => v === null || v === undefined || v === '' || Number.isNaN(Number(v));
const notPositive = (v) => !(Number(v) > 0);

const RULES = {
  account: (a) => (a.type === 'credit' ? [
    ['creditLimit', 'Total credit line', (x) => notPositive(x.creditLimit)],
    ['apr', 'Interest rate', (x) => blankNum(x.apr)],
    ['minPayment', 'Minimum payment', (x) => blankNum(x.minPayment)],
    ['dueDay', 'Due day', (x) => blankNum(x.dueDay)],
  ] : []),
  debt: () => [
    ['balance', 'Balance owed', (x) => notPositive(x.startingBalance)],
    ['apr', 'Interest rate', (x) => blankNum(x.apr)],
    ['minPayment', 'Minimum payment', (x) => blankNum(x.minPayment)],
    ['dueDay', 'Due day', (x) => blankNum(x.dueDay)],
  ],
  recurring: (r) => [
    ['amount', 'Amount', (x) => notPositive(x.amount)],
    ['accountId', r.kind === 'income' ? 'Paid into' : 'Paid from', (x) => !x.accountId],
  ],
  project: () => [['rate', 'Pay rate', (x) => notPositive(x.rate)]],
  goal: () => [
    ['target', 'Target amount', (x) => notPositive(x.target)],
    ['targetDate', 'Target date', (x) => !x.targetDate],
  ],
};

const COLLECTION = { account: 'accounts', debt: 'debts', recurring: 'recurring', project: 'projects', goal: 'savingsGoals' };

export const findItem = (s, kind, id) => s[COLLECTION[kind]]?.find((x) => x.id === id);

export function missingFields(s, kind, item) {
  if (!item) return [];
  return RULES[kind](item).filter(([, , empty]) => empty(item)).map(([f]) => f);
}
export function fieldLabel(kind, item, field) {
  return RULES[kind](item).find(([f]) => f === field)?.[1] || field;
}

// ---------- Opening the exact form ----------
// Each page registers how to open its own edit form, so this file doesn't import the pages.
const fixers = {};
const ROUTES = { account: '#/money/accounts', debt: '#/debt', recurring: '#/bills', project: '#/time', goal: '#/money/savings' };
export function registerFixer(kind, open) { fixers[kind] = open; }
// Open another page's form from here (category, recurring, debt…), e.g. to add one on the spot.
export function openFixer(kind, ...args) { return fixers[kind]?.(...args); }

export function openFix(store, kind, id, fields = []) {
  const item = findItem(store.state, kind, id);
  if (!item || !fixers[kind]) return;
  if (location.hash.split('?')[0] !== ROUTES[kind]) location.hash = ROUTES[kind];
  highlightNext(fields);
  fixers[kind](store, item);
}

// ---------- "Add a reminder or leave blank?" after saving ----------
export function askAboutBlanks(store, kind, id) {
  // Wait for the form that was just saved to close first.
  setTimeout(() => {
    const s = store.state;
    const item = findItem(s, kind, id);
    if (!item) return;
    const missing = missingFields(s, kind, item);
    const rem = (s.reminders || []).find((r) => r.kind === kind && r.itemId === id);
    const known = new Set([...(item.blankOk || []), ...(rem?.fields || [])]);
    const fresh = missing.filter((f) => !known.has(f));

    // Keep an existing reminder in step with what's still empty.
    if (rem) {
      const still = rem.fields.filter((f) => missing.includes(f));
      if (still.length !== rem.fields.length) {
        store.update((st) => {
          if (!still.length) st.reminders = st.reminders.filter((r) => r.id !== rem.id);
          else st.reminders.find((r) => r.id === rem.id).fields = still;
        });
      }
    }
    if (!fresh.length) return;

    const labels = fresh.map((f) => fieldLabel(kind, item, f));
    let choice = 'blank';
    openDialog({
      title: 'Some boxes are empty',
      submitLabel: 'Add reminder',
      cancelLabel: 'Leave blank',
      body: `
        <p><strong>${escapeHtml(item.name)}</strong> is missing:</p>
        <ul class="missing-list">${labels.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>
        <p class="muted small">Add a reminder and it will show under Needs attention on Home until you fill ${fresh.length === 1 ? 'it' : 'them'} in. Tapping the reminder takes you straight to the box.</p>`,
      onSubmit() {
        choice = 'remind';
        store.sameAction();
        store.update((st) => {
          st.reminders = st.reminders || [];
          const r = st.reminders.find((x) => x.kind === kind && x.itemId === id);
          if (r) r.fields = [...new Set([...r.fields, ...fresh])];
          else st.reminders.push({ id: uid(), kind, itemId: id, fields: fresh, createdAt: new Date().toISOString() });
        });
        toast('Reminder added to Home');
        return undefined;
      },
      onClose(reason) {
        if (choice !== 'blank' || reason !== 'cancel') return;
        store.sameAction();
        store.update((st) => {
          const it = findItem(st, kind, id);
          if (it) it.blankOk = [...new Set([...(it.blankOk || []), ...fresh])];
        });
      },
    });
  }, 50);
}

// Reminders that still have empty boxes, ready to show.
export function activeReminders(s) {
  return (s.reminders || []).map((r) => {
    const item = findItem(s, r.kind, r.itemId);
    if (!item || item.archived) return null;
    const missing = missingFields(s, r.kind, item);
    const fields = r.fields.filter((f) => missing.includes(f));
    return fields.length ? { ...r, item, fields, labels: fields.map((f) => fieldLabel(r.kind, item, f)) } : null;
  }).filter(Boolean);
}

// ---------- "Has this payment been completed?" ----------
// Bills and subscriptions that were due today or earlier and aren't recorded as paid.
export function duePayments(s) {
  const today = startOfDay(new Date());
  return schedule(s, { start: addDays(today, -60), end: addDays(today, 1) }, ['bill', 'subscription'])
    .filter((o) => !o.paid && o.days <= 0);
}
export const markedNotPaid = (o) => (o.item.notPaid || []).includes(dayKey(o.date));

// Answers to "Has this payment been completed?" (asked in its own section on Home).
export function answerPaid(store, item, dateKey, answer) {
  if (answer === 'update') {
    location.hash = '#/bills';
    setTimeout(() => fixers.recurring?.(store, store.state.recurring.find((x) => x.id === item.id)), 50);
    return;
  }
  if (answer === 'no') {
    store.update((st) => {
      const r = st.recurring.find((x) => x.id === item.id);
      if (r) r.notPaid = [...new Set([...(r.notPaid || []), dateKey])];
    });
    toast(`${item.name} moved to Needs attention`);
    return;
  }
  // Yes: record it. Without an account or amount, open the payment form to fill those in.
  if (!item.accountId || !(Number(item.amount) > 0)) {
    fixers.pay?.(store, item, dateKey);
    return;
  }
  // Rent: "Yes" records only what was still left for that month.
  const amount = isRunning(item) ? round2(Number(item.amount) - paidSoFar(store.state, item, parseDate(dateKey))) : Number(item.amount);
  store.update((st) => {
    st.transactions.push({
      id: uid(), type: 'expense', amount, date: dateKey, accountId: item.accountId,
      category: item.kind === 'subscription' ? 'subscriptions' : 'bills', source: null, payee: item.name,
      debtId: item.debtId || null, recurringId: item.id, dueDate: dateKey, note: '', toAccountId: null, goalId: null,
      createdAt: new Date().toISOString(),
    });
    const r = st.recurring.find((x) => x.id === item.id);
    if (r?.notPaid) r.notPaid = r.notPaid.filter((d) => d !== dateKey);
  });
  toast(`${item.name} payment of ${money(amount)} recorded`);
}

export function openPayForm(store, item, dateKey) { fixers.pay?.(store, item, dateKey); }

// ---------- Possible duplicates: same date, name and amount ----------
const dupKey = (t) => `${t.type}|${t.date}|${String(t.payee || '').trim().toLowerCase()}|${Number(t.amount).toFixed(2)}`;

export function duplicateGroups(s) {
  const map = new Map();
  for (const t of s.transactions) {
    if (t.type === 'transfer' || !t.payee) continue;
    const k = dupKey(t);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(t);
  }
  return [...map.values()].filter((g) => g.length > 1 && g.some((t) => !t.dupOk))
    .sort((a, b) => b[0].date.localeCompare(a[0].date));
}

export const duplicateIds = (s) => new Set(duplicateGroups(s).flat().map((t) => t.id));

export function reviewDuplicates(store, id) {
  const s = store.state;
  const group = duplicateGroups(s).find((g) => g.some((t) => t.id === id));
  if (!group) return;
  const t0 = group[0];
  const acct = (t) => s.accounts.find((a) => a.id === t.accountId)?.name || 'No account';
  const added = (t) => (t.createdAt ? `${shortDate(t.createdAt)} ${new Date(t.createdAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : '');
  openDialog({
    title: 'Possible duplicate',
    submitLabel: 'Keep all',
    cancelLabel: 'Decide later',
    body: `
      <p><strong>${escapeHtml(t0.payee)}</strong> · ${money(t0.amount)} on ${shortDate(t0.date)} was entered ${group.length} times.</p>
      <div class="dup-list">
        ${group.map((t, i) => `
          <div class="dup-row">
            <span class="entry-main"><span class="entry-title">Entry ${i + 1}</span><span class="entry-sub muted">${escapeHtml(acct(t))}${t.imported ? ' · from bank file' : ''}${t.auto ? ' · automatic' : ''}${added(t) ? ` · added ${added(t)}` : ''}</span></span>
            <button type="button" class="btn secondary small-btn" data-edit="${t.id}">Edit</button>
            <button type="button" class="btn danger small-btn" data-del="${t.id}">Delete</button>
          </div>`).join('')}
      </div>
      <p class="muted small">Delete the extra entry, or tap Keep all if they're separate purchases (like two coffees on the same day).</p>`,
    onOpen(form, close) {
      form.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => {
        close();
        setTimeout(() => openTransactionDialog(store, { tx: store.state.transactions.find((t) => t.id === b.dataset.edit) }), 50);
      }));
      form.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => {
        store.remove('transactions', b.dataset.del);
        toast('Entry deleted');
        close();
      }));
    },
    onSubmit() {
      store.update((st) => { for (const t of group) { const x = st.transactions.find((y) => y.id === t.id); if (x) x.dupOk = true; } });
      toast('Kept all entries');
      return undefined;
    },
  });
}
