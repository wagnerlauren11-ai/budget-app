// "Review last action" (button at the bottom of every screen): shows what your last saved change did,
// opens each item so you can edit it, and can undo the whole action. One step back only.
import { openDialog } from './dialog.js';
import { escapeHtml, money, toast } from './utils.js';
import { shortDate } from './dates.js';
import { openFixer } from './attention.js';
import { openTransactionDialog } from './txdialog.js';
import { showInReview } from './views/review.js';

// [collection, what to call one, the form that edits it (see registerFixer)]
const KINDS = [
  ['transactions', 'Transaction', 'tx'],
  ['imports', 'Transaction in Review', 'review'],
  ['recurring', 'Bill, subscription or income', 'recurring'],
  ['debts', 'Debt', 'debt'],
  ['accounts', 'Account', 'account'],
  ['categories', 'Category', 'category'],
  ['incomeSources', 'Income source', 'source'],
  ['savingsGoals', 'Savings goal', 'goal'],
  ['projects', 'Job', 'project'],
  ['timeEntries', 'Time entry', 'entry'],
  ['notes', 'Note', 'note'],
  ['categoryRules', 'Category rule', 'rule'],
  ['payeeNames', 'Store name', null],
  ['debtPlans', 'Payoff plan', null],
  ['reminders', 'Reminder', null],
  ['bankFiles', 'Bank file', null],
];
const OTHER = { settings: 'Settings changed', monthlyGoals: 'Monthly goal changed', budgetHistory: 'Budget amounts changed', activeTimer: 'Stopwatch changed', noGroup: 'Review grouping changed' };
const SCREENS = { dashboard: 'Home', time: 'Time', money: 'Money', 'money/activity': 'Money › Activity', 'money/accounts': 'Money › Accounts', 'money/budget': 'Money › Budget', 'money/savings': 'Money › Savings', 'money/review': 'Review', bills: 'Bills', debt: 'Debt', more: 'More', settings: 'Settings' };
const MAX_ROWS = 50;

function nameOf(s, key, x) {
  if (key === 'transactions' || key === 'imports') {
    const what = x.payee || s.categories.find((c) => c.id === x.category)?.name || s.incomeSources.find((c) => c.id === x.source)?.name || (x.type === 'transfer' ? 'Transfer' : 'Transaction');
    return `${what} · ${x.type === 'income' ? '+' : x.type === 'expense' ? '−' : ''}${money(x.amount)} · ${shortDate(x.date)}`;
  }
  if (key === 'categoryRules') return x.match;
  if (key === 'timeEntries') return `${s.projects.find((p) => p.id === x.projectId)?.name || 'Time'} · ${shortDate(x.start)}`;
  return x.name || x.title || x.from || x.text?.slice(0, 40) || '';
}

// What differs between the data before the action and now.
export function changesSince(before, now) {
  const rows = [];
  const moved = new Set();
  const byId = (list) => new Map((list || []).map((x) => [x.id, x]));
  const oldImports = byId(before.imports);
  for (const [key, label, form] of KINDS) {
    const a = byId(before[key]);
    const b = byId(now[key]);
    for (const [id, x] of b) {
      if (key === 'transactions' && !a.has(id) && oldImports.has(id)) { moved.add(id); rows.push({ verb: 'Uploaded', label, key, form, id, item: x }); }
      else if (!a.has(id)) rows.push({ verb: 'Added', label, key, form, id, item: x });
      else if (JSON.stringify(a.get(id)) !== JSON.stringify(x)) rows.push({ verb: 'Changed', label, key, form, id, item: x });
    }
    for (const [id, x] of a) if (!b.has(id) && !(key === 'imports' && moved.has(id))) rows.push({ verb: 'Deleted', label, key, form: null, id, item: x });
  }
  const other = Object.keys(OTHER).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(now[k])).map((k) => OTHER[k]);
  return { rows, other };
}

function edit(store, row) {
  const s = store.state;
  const item = (s[row.key] || []).find((x) => x.id === row.id);
  if (!item) return;
  if (row.form === 'tx') openTransactionDialog(store, { tx: item });
  else if (row.form === 'review') showInReview(item.id);
  else openFixer(row.form, store, item);
}

export function openLastAction(store) {
  const last = store.lastAction();
  if (!last) {
    openDialog({ title: 'Last action', submitLabel: 'OK', cancelLabel: null, body: '<p class="muted">Nothing to review yet. Your next change will show up here.</p>', onSubmit() {} });
    return;
  }
  const s = store.state;
  const { rows, other } = changesSince(last.before, s);
  const at = new Date(last.at);
  const where = SCREENS[last.screen] || SCREENS[last.screen.split('/')[0]] || 'Home';
  const lostFile = rows.some((r) => r.key === 'bankFiles' && r.verb === 'Deleted');
  openDialog({
    title: 'Last action',
    submitLabel: 'Done',
    cancelLabel: null,
    extraButtons: '<button type="button" class="btn danger" data-undo>Undo entire action</button>',
    body: `
      <p class="muted small">On ${escapeHtml(where)} · ${shortDate(at)} ${at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</p>
      <div class="dup-list">
        ${rows.slice(0, MAX_ROWS).map((r, i) => `
          <div class="dup-row">
            <span class="entry-main"><span class="entry-title">${escapeHtml(nameOf(r.verb === 'Deleted' ? last.before : s, r.key, r.item) || r.label)}</span><span class="entry-sub muted">${r.verb} · ${r.label}</span></span>
            ${r.form ? `<button type="button" class="btn secondary small-btn" data-row="${i}">Edit</button>` : ''}
          </div>`).join('')}
        ${other.map((t) => `<div class="dup-row"><span class="entry-main"><span class="entry-title">${t}</span></span></div>`).join('')}
      </div>
      ${rows.length > MAX_ROWS ? `<p class="muted small">…and ${rows.length - MAX_ROWS} more. Undo covers all of them.</p>` : ''}
      ${lostFile ? '<p class="small text-warn">Undo brings back the bank file\'s transactions and details, but not the saved copy of the file. Attach it again if you want to rescan it.</p>' : ''}`,
    onOpen(form, close) {
      form.querySelectorAll('[data-row]').forEach((b) => b.addEventListener('click', () => {
        close();
        setTimeout(() => edit(store, rows[Number(b.dataset.row)]), 50);
      }));
      form.querySelector('[data-undo]').addEventListener('click', () => {
        if (!confirm('Undo this entire action? Everything it changed goes back to how it was.')) return;
        close();
        store.undoLast();
        toast('Action undone');
      });
    },
    onSubmit() {},
  });
}
