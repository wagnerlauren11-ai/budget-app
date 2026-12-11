// One-time changes to data already on the phone, for things set up earlier from the setup file.
// Each fixup runs once (tracked in settings.fixups) and only changes items it recognizes by name.
import { uid } from './utils.js';
import { storeName } from './categorize.js';

const FIXUPS = [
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
];

export function runFixups(store) {
  const done = store.state.settings.fixups || [];
  const todo = FIXUPS.filter((f) => !done.includes(f.id));
  if (!todo.length) return;
  store.update((st) => {
    for (const f of todo) f.run(st);
    st.settings.fixups = [...(st.settings.fixups || []), ...todo.map((f) => f.id)];
  });
}
