// One-time changes to data already on the phone, for things set up earlier from the setup file.
// Each fixup runs once (tracked in settings.fixups) and only changes items it recognizes by name.
import { uid } from './utils.js';
import { storeName } from './categorize.js';
import { autoLink } from './paylink.js';

const FIXUPS = [
  {
    id: 'rent-monthly-2026-12',
    // Rent becomes one total a month (due by month end), paid in pieces. A weekly amount is turned
    // into the monthly one (four weeks). Returns false to try again later if there's no rent bill yet.
    run(st) {
      const r = st.recurring.find((x) => x.kind === 'bill' && /\brent\b/i.test(x.name || ''));
      if (!r) return false;
      const weeks = { weekly: 4, biweekly: 2 }[r.frequency] || 1;
      if (Number(r.amount) > 0) r.amount = Number(r.amount) * weeks;
      const d = new Date();
      Object.assign(r, { frequency: 'monthly', dueDay: 31, runningFrom: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` });
      return true;
    },
  },
  {
    id: 'payback-category-2026-12',
    // A "Payback" withdrawal category, for paying back money you borrowed.
    run(st) {
      if (st.categories.some((c) => /pay ?back/i.test(c.name))) return;
      st.categories.push({ id: 'payback', name: 'Payback' });
    },
  },
  {
    id: 'savings-split-2026-12',
    // Two savings accounts: rename the original, add the second.
    run(st) {
      const byName = (n) => st.accounts.find((a) => a.name.trim().toLowerCase() === n.toLowerCase());
      const old = st.accounts.find((a) => a.type === 'savings' && a.name.trim().toLowerCase() === 'savings');
      if (!old && !byName('Emergency Fund (Reserve)')) return; // not set up from the setup file
      if (old && !byName('Emergency Fund (Reserve)')) old.name = 'Emergency Fund (Reserve)';
      if (!byName('Long Term (Growth)')) {
        st.accounts.push({
          id: uid(), name: 'Long Term (Growth)', type: 'savings', startingBalance: 0,
          creditLimit: null, apr: null, minPayment: null, dueDay: null, note: '', archived: false,
          createdAt: new Date().toISOString(),
        });
      }
    },
  },
  {
    id: 'drop-dot-com-2026-12',
    // Store names: "Amazon.com" -> "Amazon".
    run(st) {
      for (const t of st.transactions) if (t.payee && /\.com\b/i.test(t.payee)) t.payee = storeName(t.payee);
    },
  },
  {
    id: 'imports-pending-2026-12',
    // Imported transactions now wait in Review (not counted) until "Upload all".
    // Anything imported before bank files were kept is grouped as one "Earlier import".
    run(st) {
      const waiting = st.transactions.filter((t) => t.review);
      st.transactions = st.transactions.filter((t) => !t.review);
      st.imports = [...(st.imports || []), ...waiting];
      const earlier = [...st.transactions, ...st.imports].filter((t) => t.imported && !t.fileId);
      if (!earlier.length) return;
      const counts = {};
      for (const t of earlier) counts[t.accountId] = (counts[t.accountId] || 0) + 1;
      const id = uid();
      st.bankFiles = st.bankFiles || [];
      st.bankFiles.push({
        id, name: 'Earlier import', kind: null, accountId: Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0],
        cols: null, flip: false, saved: false,
        importedAt: earlier.map((t) => t.createdAt).filter(Boolean).sort()[0] || new Date().toISOString(),
      });
      for (const t of earlier) t.fileId = id;
    },
  },
  {
    id: 'one-money-page-2026-12',
    // The work account and savings goals were removed from the app. Transfers already recorded stay.
    run(st) {
      const gone = new Set(st.accounts.filter((a) => a.type === 'work').map((a) => a.id));
      st.accounts = st.accounts.filter((a) => !gone.has(a.id));
      for (const p of st.projects || []) if (gone.has(p.payAccountId)) Object.assign(p, { payAccountId: null, payFrom: null });
      st.reminders = (st.reminders || []).filter((r) => r.kind !== 'goal' && !gone.has(r.itemId));
    },
  },
  {
    id: 'earnings-2026-12',
    // Time tracking became Earnings: hours that counted toward your goal carry over, and the stopwatch stops.
    run(st) {
      const counts = new Set((st.projects || []).filter((p) => p.countsTowardGoal !== false).map((p) => p.id));
      for (const e of st.timeEntries || []) {
        const hours = Math.max(0, (Date.parse(e.end) - Date.parse(e.start) - (e.breakMs || 0)) / 3.6e6);
        const amount = Math.round(hours * (Number(e.rate) || 0) * 100) / 100;
        if (!counts.has(e.projectId) || !(amount > 0)) continue;
        const d = new Date(e.start);
        const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        st.earnings.push({ id: uid(), date, hours, rate: Number(e.rate) || 0, amount, createdAt: new Date().toISOString() });
      }
      st.activeTimer = null;
      st.reminders = (st.reminders || []).filter((r) => r.kind !== 'project');
    },
  },
  {
    id: 'autolink-waiting-2026-12',
    // Imports already waiting in Review get a bill, subscription or debt guess too.
    run(st) {
      for (const t of st.imports || []) if (t.review) autoLink(st, t);
    },
  },
];

export function runFixups(store) {
  const done = store.state.settings.fixups || [];
  const todo = FIXUPS.filter((f) => !done.includes(f.id));
  if (!todo.length) return;
  store.update((st) => {
    const ran = todo.filter((f) => f.run(st) !== false);
    st.settings.fixups = [...(st.settings.fixups || []), ...ran.map((f) => f.id)];
  }, { silent: true });
}
