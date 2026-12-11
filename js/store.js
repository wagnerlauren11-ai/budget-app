// Storage layer: all data lives in this browser (localStorage), never on a server.
// Every change goes through store.update(), which saves automatically and
// re-renders whatever is on screen.

const KEY = 'budget-app-data';
export const SCHEMA_VERSION = 1;

export const DEFAULT_CATEGORIES = [
  'Groceries', 'Dining', 'Gas', 'Transportation', 'Rent/Mortgage', 'Utilities',
  'Phone/Internet', 'Insurance', 'Subscriptions', 'Shopping', 'Health',
  'Entertainment', 'Personal care', 'Gifts', 'Fees', 'Debt payment',
  'Paycheck', 'Freelance income', 'Refund', 'Other',
];

/*
  Data model (filled in by later phases):

  projects:     { id, name, rate, color, archived, createdAt }
  timeEntries:  { id, projectId, start, end, note }            // ISO timestamps
  activeTimer:  { projectId, start, pausedMs, pausedAt } | null
  accounts:     { id, name, type: 'checking'|'savings'|'credit', last4,
                  startingBalance, creditLimit, apr, minPayment, statementDay, dueDay, archived }
  transactions: { id, date, type: 'expense'|'deposit'|'transfer', amount,
                  accountId, toAccountId, category, payee, note, billId, billMonth, debtId }
  bills:        { id, name, amount, dueDay, accountId, category, autopay, active }
  debts:        { id, name, kind: 'collection'|'auto'|'tax'|'medical'|'personal'|'student'|'other',
                  startingBalance, apr, minPayment, dueDay, notes, archived }
*/
function defaultState() {
  return {
    version: SCHEMA_VERSION,
    settings: {
      currency: 'USD',
      weekStart: 1,          // 0 = Sunday, 1 = Monday
      theme: 'system',       // 'system' | 'light' | 'dark'
      lastBackupAt: null,
    },
    projects: [],
    timeEntries: [],
    activeTimer: null,
    accounts: [],
    transactions: [],
    categories: [...DEFAULT_CATEGORIES],
    bills: [],
    debts: [],
  };
}

// Fills in anything missing so older saves and backups keep working as the app grows.
function migrate(data) {
  const base = defaultState();
  const out = { ...base, ...data, settings: { ...base.settings, ...(data.settings || {}) } };
  for (const key of ['projects', 'timeEntries', 'accounts', 'transactions', 'categories', 'bills', 'debts']) {
    if (!Array.isArray(out[key])) out[key] = base[key];
  }
  out.version = SCHEMA_VERSION;
  return out;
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
const listeners = new Set();
let onSaveError = () => {};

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

  update(fn) {
    fn(state);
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
    state = migrate(data);
    persist();
    notify();
  },

  reset() {
    state = defaultState();
    persist();
    notify();
  },
};
