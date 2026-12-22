// Storage layer: all data lives in this browser (localStorage), never on a server.
// Every change goes through store.update(), which saves automatically and
// re-renders whatever is on screen.

const KEY = 'budget-app-data';
export const SCHEMA_VERSION = 2;

// Spending categories. "auto" ones fill in from their own sections.
export const DEFAULT_CATEGORIES = [
  { id: 'groceries', name: 'Groceries' },
  { id: 'personal', name: 'Personal' },
  { id: 'food-out', name: 'Food out' },
  { id: 'activities', name: 'Activities' },
  { id: 'gas', name: 'Gas' },
  { id: 'work-supplies', name: 'Work supplies' },
  { id: 'other', name: 'Other' },
  { id: 'bills', name: 'Bills', auto: 'bills' },
  { id: 'subscriptions', name: 'Subscriptions', auto: 'subscriptions' },
  { id: 'debt', name: 'Debt payments', auto: 'debt' },
  { id: 'savings', name: 'Savings', auto: 'savings' },
];

/*
  Data model

  projects:      { id, name, rate, colorSlot, countsTowardGoal, payAccountId, payFrom, archived, createdAt }
  timeEntries:   { id, projectId, start, end, breakMs, rate, hoursOnly, note }   // ISO timestamps
  earnings:      { id, date, hours, rate, amount, createdAt }   // read from pictures; never counts in accounts
  monthlyGoals:  { 'YYYY-MM': amount }   // carries forward to later months until changed
  accounts:      { id, name, type: 'checking'|'savings'|'work'|'credit', startingBalance,
                   creditLimit, apr, minPayment, dueDay, note, archived, createdAt }
  transactions:  { id, date: 'YYYY-MM-DD', type: 'expense'|'income'|'transfer', amount,
                   accountId, toAccountId, category, source, payee, note,
                   recurringId, dueDate, dueDates (extra due dates one payment covers), debtId, goalId, auto,
                   imported, fileId, raw, guess, splits: [{ category, amount }] (deposits: [{ source, amount, note, refundOf }]) }
  imports:       same shape as transactions: imported from a bank file and waiting in Review.
                 review (true = still to check). They don't count anywhere until "Upload all"
                 moves them into transactions.
  bankFiles:     { id, name, kind: 'pdf'|'csv'|'image', accountId, role: 'tx'|'ref', cols, flip, saved, importedAt }
  noGroup:       { key, raw }  bank descriptions kept out of a store's group in Review
                 (the file itself is in IndexedDB, see js/filestore.js; saved false = not on this device)
  categories:    { id, name, auto?, archived? }
  budgetHistory: { categoryId: [{ from: 'YYYY-MM', amount }] }
  incomeSources: { id, name }
  recurring:     { id, kind: 'bill'|'subscription'|'income', name, amount,
                   frequency: 'monthly'|'weekly'|'biweekly'|'yearly', dueDay, weekday, month, anchorDate,
                   accountId, source, debtId, autopay, autopayFrom, active, note, createdAt }
  debts:         { id, name, kind: 'loan'|'medical'|'collection'|'tax'|'personal'|'other', startingBalance,
                   apr, minPayment, dueDay, agency, paymentPlan, note, archived, createdAt }
  savingsGoals:  { id, name, target, targetDate, accountId, startingSaved, createdAt }
  notes:         { id, regarding, text, createdAt, updatedAt }
  categoryRules: { id, match: 'store name', category, createdAt }   // imports from this store get this category
  payeeNames:    { id, from: 'old name, lowercase', to: 'New Name', createdAt }   // renamed stores, used for imports too
  reminders:     { id, kind: 'account'|'debt'|'recurring'|'project'|'goal', itemId, fields: [], createdAt }
  debtPlans:     { id, name, debtIds: [], mode: 'monthly'|'date', monthly, targetDate: 'YYYY-MM', strategy, createdAt }
*/
function defaultState() {
  return {
    version: SCHEMA_VERSION,
    settings: {
      currency: 'USD',
      weekStart: 6,          // 0 = Sunday, 1 = Monday, 6 = Saturday
      transferDay: 5,        // weekday to remind about moving work earnings (5 = Friday), null = off
      theme: 'system',       // 'system' | 'light' | 'dark'
      lastBackupAt: null,
      debtBudget: null,      // monthly amount for the payoff plan (null = minimums)
      payoffStrategy: 'avalanche',
      calcDebtIds: null,     // payoff calculator: debts included (null = all)
      calcMode: 'monthly',   // 'monthly' (set an amount) | 'date' (set a debt-free date)
      calcTarget: null,      // 'YYYY-MM' debt-free goal for date mode
      calcPlanId: null,      // saved plan currently open in the calculator
      colorScheme: 'teal',   // see js/schemes.js
      remindDays: null,      // remind about bills due within this many days (null = off)
    },
    projects: [],
    timeEntries: [],
    earnings: [],
    activeTimer: null,
    monthlyGoals: {},
    accounts: [],
    transactions: [],
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    budgetHistory: {},
    incomeSources: [{ id: 'other', name: 'Other' }],
    recurring: [],
    debts: [],
    savingsGoals: [],
    notes: [],
    debtPlans: [],
    reminders: [],
    categoryRules: [],
    payeeNames: [],
    imports: [],
    bankFiles: [],
    noGroup: [],
  };
}

const ARRAYS = ['projects', 'timeEntries', 'earnings', 'accounts', 'transactions', 'categories', 'incomeSources',
  'recurring', 'debts', 'savingsGoals', 'notes', 'debtPlans', 'reminders', 'categoryRules', 'payeeNames',
  'imports', 'bankFiles', 'noGroup'];
const OBJECTS = ['monthlyGoals', 'budgetHistory'];

// Lists of names are kept A to Z (each page that needs another order, like cards by amount
// used or bills by due date, sorts for itself). "Other" stays at the end.
const byName = (key) => (a, b) => (a.id === 'other') - (b.id === 'other')
  || String(a[key] || '').localeCompare(String(b[key] || ''), undefined, { sensitivity: 'base', numeric: true });
const NAME_LISTS = { categories: 'name', accounts: 'name', incomeSources: 'name', savingsGoals: 'name', debts: 'name',
  recurring: 'name', projects: 'name', debtPlans: 'name', categoryRules: 'match', payeeNames: 'to' };
function sortNames(s) {
  for (const [list, key] of Object.entries(NAME_LISTS)) if (Array.isArray(s[list])) s[list].sort(byName(key));
  return s;
}

// Fills in anything missing so older saves and backups keep working as the app grows.
function migrate(data) {
  const base = defaultState();
  const out = { ...base, ...data, settings: { ...base.settings, ...(data.settings || {}) } };
  for (const key of ARRAYS) if (!Array.isArray(out[key])) out[key] = base[key];
  for (const key of OBJECTS) if (!out[key] || typeof out[key] !== 'object' || Array.isArray(out[key])) out[key] = base[key];
  // v1 stored categories as plain names and never used them.
  if (out.categories.some((c) => typeof c === 'string')) out.categories = base.categories;
  for (const c of base.categories) if (!out.categories.some((x) => x.id === c.id) && c.auto) out.categories.push({ ...c });
  // v1 transactions used 'deposit'.
  for (const t of out.transactions) if (t.type === 'deposit') t.type = 'income';
  delete out.bills;
  out.version = SCHEMA_VERSION;
  return sortNames(out);
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? migrate(JSON.parse(raw)) : defaultState();
  } catch (err) {
    console.error('Could not read saved data', err);
    return defaultState();
  }
}

let state = load();
// Save upgraded data right away so older saved versions are converted once.
try {
  const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (raw && raw.version !== SCHEMA_VERSION) localStorage.setItem(KEY, JSON.stringify(state));
} catch { /* ignore */ }
const listeners = new Set();
let onSaveError = () => {};

// The last action (one step of undo): the data as it was before it, kept on this device only.
const LAST_KEY = 'budget-app-last-action';
let newAction = false; // set by a tap or keypress; the next saved change starts a new action
if (typeof document !== 'undefined') {
  for (const type of ['click', 'change', 'submit', 'pointerup']) document.addEventListener(type, () => { newAction = true; }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter') newAction = true; }, true);
}
function remember(before) {
  newAction = false;
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify({ at: new Date().toISOString(), screen: location.hash.replace(/^#\/?/, '').split('?')[0], before }));
  } catch {
    localStorage.removeItem(LAST_KEY); // out of space: better no undo than an old one
  }
}

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (err) {
    console.error('Save failed', err);
    onSaveError(err);
  }
}

function notify() {
  listeners.forEach((fn) => fn(state));
}

// Keep several open tabs (or the installed app + a tab) in step.
window.addEventListener('storage', (e) => {
  if (e.key === KEY) {
    state = load();
    notify();
  }
});

export const store = {
  get state() {
    return state;
  },

  // silent: a change you didn't make yourself, so it isn't "your last action".
  update(fn, { silent = false } = {}) {
    const before = newAction && !silent ? JSON.stringify(state) : null;
    fn(state);
    sortNames(state);
    if (before !== null && before !== JSON.stringify(state)) remember(JSON.parse(before));
    persist();
    notify();
  },

  // Call in a follow-up question ("Always file this here?") so its answer is undone with the action before it.
  sameAction() {
    newAction = false;
  },

  lastAction() {
    try { return JSON.parse(localStorage.getItem(LAST_KEY) || 'null'); } catch { return null; }
  },

  undoLast() {
    const last = this.lastAction();
    if (!last) return;
    localStorage.removeItem(LAST_KEY);
    newAction = false;
    state = migrate(last.before);
    persist();
    notify();
  },

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  onSaveError(fn) {
    onSaveError = fn;
  },

  // Collection helpers used by every section.
  add(collection, item) {
    this.update((s) => s[collection].push(item));
    return item;
  },
  patch(collection, id, changes) {
    this.update((s) => {
      const item = s[collection].find((x) => x.id === id);
      if (item) Object.assign(item, changes);
    });
  },
  remove(collection, id) {
    this.update((s) => {
      s[collection] = s[collection].filter((x) => x.id !== id);
    });
  },

  exportJSON() {
    return JSON.stringify({ app: 'budget-app', exportedAt: new Date().toISOString(), ...state }, null, 2);
  },

  importJSON(text) {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || data.app !== 'budget-app') {
      throw new Error('This file is not a Budget app backup.');
    }
    delete data.app;
    delete data.exportedAt;
    const before = JSON.parse(JSON.stringify(state));
    state = migrate(data);
    remember(before);
    persist();
    notify();
  },

  reset() {
    localStorage.removeItem(LAST_KEY); // erased means erased
    state = defaultState();
    persist();
    notify();
  },
};
