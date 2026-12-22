import { uid, escapeHtml, money, pct, toast } from '../utils.js';
import { openDialog } from '../dialog.js';
import { barChart } from '../charts.js';
import { monthNav, progress, options } from '../ui.js';
import { registerFixer, askAboutBlanks } from '../attention.js';
import { expenseParts } from '../categorize.js';
import { netAmount, keptShare, refundedOn, isRefund, isRefundSource, isBorrowed, paidBackOn, incomeParts, isSplitIncome, borrowedAmount } from '../refunds.js';
import { duplicateIds, reviewDuplicates } from '../attention.js';
import { renderReview, reviewCount, reviewClick, reviewChange, takeScrollToCard } from './review.js';
import { openTransactionDialog } from '../txdialog.js';
import { openCsvImport } from '../csvimport.js';
import { openBankFiles } from '../bankfiles.js';
import { inRange, shortDate } from '../dates.js';
import {
  monthKey, monthRange, shiftMonth, monthLabel, parseDate, balance, startingBalanceFor, creditSummary, cardsByUsed,
  ACCOUNT_TYPES, budgetRows, budgetFor, setBudget, manualIncome, groceryFigures,
  round2,
} from '../finance.js';

const ui = { month: monthKey(new Date()), account: 'all', type: 'all', search: '', txOpen: false, openNotes: new Set() };
const NOTE_PREVIEW = 40;
// One page. Review (imported transactions) opens from its banner and has a link back.
export function renderMoney(main, store, sub) {
  const s = store.state;
  const tab = sub === 'review' ? 'review' : 'activity';
  main.innerHTML = `
    <header class="page-header page-header-row">
      <h1>${tab === 'review' ? 'Review' : 'Money'}</h1>
      <button class="btn" type="button" data-action="add-tx">Add</button>
    </header>
    ${tab === 'review' ? '<p><a class="btn-link" href="#/money">&#8249; Money</a></p>' : ''}
    ${tab === 'review' ? renderReview(s) : activity(s)}`;
  bind(main, store, tab);
  if (tab === 'review' && takeScrollToCard()) {
    // Put the review card at the top of the screen; the header is just above if you scroll up.
    requestAnimationFrame(() => main.querySelector('section.card')?.scrollIntoView({ block: 'start' }));
  }
}

// ================= Activity =================
const catName = (s, id) => s.categories.find((c) => c.id === id)?.name || 'Other';
const acctName = (s, id) => s.accounts.find((a) => a.id === id)?.name || '';

function filteredTx(s) {
  const range = monthRange(ui.month);
  const q = ui.search.trim().toLowerCase();
  return s.transactions
    .filter((t) => inRange(parseDate(t.date), range))
    .filter((t) => ui.account === 'all' || t.accountId === ui.account || t.toAccountId === ui.account)
    .filter((t) => ui.type === 'all' || t.type === ui.type)
    .filter((t) => !q || [t.payee, t.note, ...incomeParts(t).map((p) => p.note), catName(s, t.category), acctName(s, t.accountId), String(t.amount)].join(' ').toLowerCase().includes(q))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));
}

function txRow(s, t, dupes = new Set()) {
  let title;
  let sub;
  let amount;
  if (t.type === 'transfer') {
    title = `Transfer to ${acctName(s, t.toAccountId) || 'account'}`;
    sub = `From ${acctName(s, t.accountId) || 'account'}`;
    amount = `<span class="amt">${money(t.amount)}</span>`;
  } else if (t.type === 'income') {
    title = t.payee || s.incomeSources.find((x) => x.id === t.source)?.name || 'Income';
    const srcName = (id) => s.incomeSources.find((x) => x.id === id)?.name || 'Other';
    const from = isSplitIncome(t) ? `Split: ${incomeParts(t).map((p) => `${srcName(p.source)} ${money(p.amount)}${p.note ? ` (${p.note})` : ''}`).join(' + ')}` : s.incomeSources.find((x) => x.id === t.source)?.name;
    sub = [from, acctName(s, t.accountId)].filter(Boolean).join(' · ');
    amount = `<span class="amt in">+${money(t.amount)}</span>`;
  } else {
    title = t.payee || catName(s, t.category);
    sub = [expenseParts(t).length > 1 ? `Split: ${expenseParts(t).map((p) => catName(s, p.category)).join(' + ')}` : catName(s, t.category), acctName(s, t.accountId)].filter(Boolean).join(' · ');
    amount = `<span class="amt">&minus;${money(t.amount)}</span>`;
  }
  if (t.type === 'expense' && refundedOn(s, t.id) > 0) sub += ` · Refunded ${money(refundedOn(s, t.id))} · net ${money(netAmount(s, t))}`;
  if (isRefund(s, t)) {
    for (const p of incomeParts(t).filter((x) => isRefundSource(s, x.source))) {
      const orig = s.transactions.find((x) => x.id === p.refundOf);
      sub += orig ? ` · refund of ${orig.payee || 'a purchase'}` : ' · refund, not linked';
    }
  }
  if (isBorrowed(s, t)) {
    const back = paidBackOn(s, t.id);
    sub += back > 0 ? ` · Paid back ${money(back)} · still owe ${money(Math.max(0, borrowedAmount(s, t) - back))}` : ' · borrowed, not income';
  }
  if (t.type === 'expense' && t.paybackOf) {
    const dep = s.transactions.find((x) => x.id === t.paybackOf);
    sub += ` · payback${dep ? ` of ${dep.payee || 'borrowed funds'}` : ''}`;
  }
  if (t.auto) sub += ' · automatic';
  if (t.review) sub += ' · to review';
  const note = (t.note || '').trim();
  const long = note.length > NOTE_PREVIEW || note.includes('\n');
  const open = long && ui.openNotes.has(t.id);
  const preview = long ? `${note.split('\n')[0].slice(0, NOTE_PREVIEW).trimEnd()}…` : note;
  const noteBlock = note ? `
    <div class="entry-note">
      <span class="entry-note-text${open ? ' open' : ''}">${escapeHtml(open ? note : preview)}</span>
      ${long ? `<button type="button" class="btn-link small" data-action="toggle-note" data-id="${t.id}" aria-expanded="${open}">${open ? 'Show less' : 'Show more'}</button>` : ''}
    </div>` : '';
  return `${note ? '<div class="entry-wrap">' : ''}
    <button type="button" class="entry-row" data-action="edit-tx" data-id="${t.id}">
      <span class="entry-main">
        <span class="entry-title">${escapeHtml(title)}${dupes.has(t.id) ? ' <span class="chip warn">Possible duplicate</span>' : ''}</span>
        <span class="entry-sub muted">${escapeHtml(sub)}</span>
      </span>
      <span class="entry-nums">${amount}</span>
    </button>${noteBlock}${note ? '</div>' : ''}`;
}

function txList(s) {
  const list = filteredTx(s);
  const dupes = duplicateIds(s);
  if (!list.length) return `<p class="muted">${s.transactions.length ? 'No transactions match.' : 'No transactions yet. Tap Add or the + button to record an expense.'}</p>`;
  const days = new Map();
  for (const t of list) {
    if (!days.has(t.date)) days.set(t.date, []);
    days.get(t.date).push(t);
  }
  return [...days.entries()].map(([date, ts]) => `
    <div class="day-group">
      <div class="day-head"><span>${shortDate(date)}</span></div>
      ${ts.map((t) => txRow(s, t, dupes)).join('')}
    </div>`).join('');
}

function activity(s) {
  const range = monthRange(ui.month);
  let spent = 0;
  for (const t of s.transactions) {
    if (t.type === 'expense' && inRange(parseDate(t.date), range)) spent += netAmount(s, t);
  }
  spent -= groceryFigures(s, range).credit;
  const income = manualIncome(s, range);
  // Spending by category counts the same way as the Budget tab, so the two always agree.
  const rows = budgetRows(s, ui.month);
  const unused = rows.filter((r) => !(r.spent > 0 || r.budget > 0) && !r.cat.archived).sort((a, b) => a.cat.name.localeCompare(b.cat.name));
  const cats = rows.filter((r) => r.spent > 0 || r.budget > 0)
    .sort((a, b) => b.spent - a.spent || a.cat.name.localeCompare(b.cat.name));
  const maxCat = Math.max(0, ...cats.map((r) => r.spent));
  const catSpent = cats.reduce((a, r) => a + r.spent, 0);
  const catBudget = cats.reduce((a, r) => a + r.budget, 0);
  const vsBudget = (used, budget) => `<strong${budget && used > budget + 0.005 ? ' class="text-warn"' : ''}>${money(used)} / ${budget ? money(budget) : 'no budget'}</strong>`;

  // Bills, subscriptions and debt budgets fill in from their own pages, so those rows open them.
  const catTap = (r) => (r.cat.auto && r.cat.auto !== 'savings'
    ? `data-action="goto-auto" data-auto="${r.cat.auto}"`
    : `data-action="edit-category" data-id="${r.cat.id}"`);

  const months = [];
  for (let i = 5; i >= 0; i--) {
    const k = shiftMonth(ui.month, -i);
    const r = monthRange(k);
    const total = s.transactions.reduce((a, t) => a + (t.type === 'expense' && inRange(parseDate(t.date), r) ? netAmount(s, t) : 0), 0) - groceryFigures(s, r).credit;
    months.push({
      label: monthLabel(k, { month: 'short' }),
      title: monthLabel(k),
      total,
      segments: [{ value: total, color: 'var(--accent)' }],
      tip: `<div class="tip-title">${escapeHtml(monthLabel(k))}</div><div class="tip-total"><span>Spent</span><strong>${escapeHtml(money(total))}</strong></div>`,
    });
  }

  return `
    <div class="filters">
      ${monthNav(ui.month)}
    </div>

    <div class="stat-grid three">
      <div class="card stat"><span class="stat-label">Money in</span><span class="stat-value">${money(income)}</span><span class="muted small">Deposits counted as income</span></div>
      <div class="card stat"><span class="stat-label">Spent</span><span class="stat-value">${money(spent)}</span><span class="muted small">Expenses</span></div>
      <div class="card stat"><span class="stat-label">Difference</span><span class="stat-value">${income - spent < 0 ? '&minus;' : ''}${money(Math.abs(income - spent))}</span><span class="muted small">${income >= spent ? 'More in than out' : 'More out than in'}</span></div>
    </div>

    ${reviewCount(s) ? `<a class="card notice review-banner" href="#/money/review"><span><strong>${reviewCount(s)} imported transaction${reviewCount(s) === 1 ? '' : 's'} to review</strong><span class="muted small block">Check they're in the right categories</span></span><span aria-hidden="true">&#8250;</span></a>` : ''}

    <section class="card">
      <h2>Spending by category</h2>
      <p class="muted small">${monthLabel(ui.month)} · tap a category to set its budget</p>
      <div class="hbar-head hbar-total"><span>Total spent / budget</span>${vsBudget(catSpent, catBudget)}</div>
      <div class="hbar-list">
        ${cats.map((r) => `
          <button type="button" class="hbar" ${catTap(r)}>
            <span class="hbar-head"><span>${escapeHtml(r.cat.name)}</span>${vsBudget(r.spent, r.budget)}</span>
            <span class="hbar-track"><span style="width:${maxCat ? (r.spent / maxCat) * 100 : 0}%"></span></span>
          </button>`).join('')}
      </div>
      ${unused.length ? `<details class="more-cats"><summary>Other categories (${unused.length})</summary>
        ${unused.map((r) => `<button type="button" class="hbar" ${catTap(r)}><span class="hbar-head"><span>${escapeHtml(r.cat.name)}</span></span></button>`).join('')}
      </details>` : ''}
      <button type="button" class="btn-link small" data-action="add-category">+ Add category</button>
    </section>

    <section class="card tx-card">
      <details class="tx-drop"${ui.txOpen ? ' open' : ''}>
        <summary><h2>Transactions</h2></summary>
        <div class="filters">
        <select id="f-account" aria-label="Account filter">
          <option value="all">All accounts</option>${options(s.accounts, ui.account)}
        </select>
        <select id="f-type" aria-label="Type filter">
          ${[['all', 'All types'], ['expense', 'Expenses'], ['income', 'Income'], ['transfer', 'Transfers']].map(([id, l]) => `<option value="${id}" ${ui.type === id ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
        <input id="f-search" type="search" placeholder="Search" aria-label="Search transactions" value="${escapeHtml(ui.search)}">
        </div>
        <div id="tx-list">${txList(s)}</div>
      </details>
      <div class="btn-row tight tx-tools">
        <button class="btn secondary small-btn" type="button" data-action="bank-files">Bank files</button>
        <button class="btn secondary small-btn" type="button" data-action="import-csv">Import bank file</button>
      </div>
    </section>

    ${accountsBox(s)}
    ${cardsBox(s)}

    <section class="card">
      <h2>Spending, last 6 months</h2>
      ${barChart({ buckets: months, format: (v) => money(v), tickFormat: (v) => money(v).replace(/\.00$/, ''), label: 'Spending by month' })}
    </section>`;
}

// ================= Accounts =================
function accountsBox(s) {
  const list = s.accounts.filter((a) => !a.archived && a.type !== 'credit').sort((a, b) => a.name.localeCompare(b.name));
  const archived = s.accounts.filter((a) => a.archived).sort((a, b) => a.name.localeCompare(b.name));
  return `
    <section class="card">
      <h2>Accounts</h2>
      ${list.map((a) => accountRow(s, a)).join('') || '<p class="muted">Add your checking and savings accounts. Balances then update as you record money.</p>'}
      ${archived.length ? `<details class="archived"><summary>Archived accounts (${archived.length})</summary>${archived.map((a) => accountRow(s, a)).join('')}</details>` : ''}
      <div class="btn-row tight">
        <button class="btn secondary small-btn" type="button" data-action="add-account">Add account</button>
        <button class="btn secondary small-btn" type="button" data-action="transfer">Transfer money</button>
      </div>
    </section>`;
}

function cardsBox(s) {
  const list = cardsByUsed(s, s.accounts.filter((a) => !a.archived));
  if (!list.length) return '';
  const credit = creditSummary(s);
  return `
    <section class="card">
      <div class="card-head">
        <h2>Credit cards</h2>
        <span class="card-total"><span class="muted small">Total used / credit line</span><strong>${money(credit.used)} / ${money(credit.limit)}</strong></span>
      </div>
      ${list.map((a) => accountRow(s, a)).join('')}
    </section>`;
}

function utilTone(u) {
  return u >= 0.7 ? 'over' : u >= 0.3 ? 'warn' : 'ok';
}

function accountRow(s, a) {
  const bal = balance(s, a);
  if (a.type === 'credit') {
    const limit = Number(a.creditLimit) || 0;
    const used = Math.max(0, bal);
    const u = limit ? used / limit : 0;
    return `
      <button type="button" class="entry-row stacked" data-action="edit-account" data-id="${a.id}">
        <span class="row-line">
          <span class="entry-main">
            <span class="entry-title">${escapeHtml(a.name)}</span>
            <span class="entry-sub muted">${a.apr ? `${pct(a.apr)}% interest` : Number(a.monthlyRate) ? '' : 'Interest rate not set'}${Number(a.monthlyRate) ? `${a.apr ? ' · ' : ''}${pct(a.monthlyRate)}% a month` : ''}${a.dueDay ? ` · due on the ${ordinal(a.dueDay)}` : ''}${Number(a.monthlyFee) ? ` · ${money(a.monthlyFee)} monthly fee` : ''}</span>
          </span>
          <span class="entry-nums"><span>${money(used)}</span><span class="muted small">used</span></span>
        </span>
        ${limit ? `${progress(u, utilTone(u), `${a.name} credit used`)}
        <span class="row-line small muted"><span>${money(Math.max(0, limit - used))} available</span><span>${money(limit)} credit line · ${Math.round(u * 100)}%</span></span>` : '<span class="small muted">Credit line not set</span>'}
      </button>`;
  }
  return `
    <div class="account-row">
      <button type="button" class="entry-row" data-action="edit-account" data-id="${a.id}">
        <span class="entry-main">
          <span class="entry-title">${escapeHtml(a.name)}</span>
          <span class="entry-sub muted">${ACCOUNT_TYPES[a.type] || ''}</span>
        </span>
        <span class="entry-nums"><span>${bal < 0 ? '&minus;' : ''}${money(Math.abs(bal))}</span></span>
      </button>
    </div>`;
}

export function ordinal(n) {
  const v = Number(n);
  const sfx = v % 100 >= 11 && v % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[v % 10] || 'th');
  return `${v}${sfx}`;
}

export function accountDialog(store, a, defaults = {}) {
  const s = store.state;
  const hasTx = a && s.transactions.some((t) => t.accountId === a.id || t.toAccountId === a.id);
  let extra = '';
  if (a && hasTx) extra = `<button type="button" class="btn danger" data-archive>${a.archived ? 'Restore' : 'Archive'}</button>`;
  else if (a) extra = '<button type="button" class="btn danger" data-delete>Delete</button>';
  const type = a?.type || defaults.type || 'checking';
  openDialog({
    title: a ? 'Edit account' : 'Add account',
    submitLabel: a ? 'Save' : 'Add account',
    extraButtons: extra,
    body: `
      <label class="field">Name
        <input name="name" required maxlength="40" value="${escapeHtml(a?.name || '')}" placeholder="e.g. Checking">
      </label>
      <label class="field">Type
        <select name="type">${Object.entries(ACCOUNT_TYPES).map(([id, l]) => `<option value="${id}" ${id === type ? 'selected' : ''}>${l}</option>`).join('')}</select>
      </label>
      <label class="field"><span data-bal-label>${type === 'credit' ? 'Amount used right now' : 'Balance right now'}</span>
        <input name="balance" type="number" inputmode="decimal" step="0.01" value="${a && balance(s, a) !== 0 ? balance(s, a) : ''}" placeholder="0.00">
      </label>
      <div data-credit ${type === 'credit' ? '' : 'hidden'}>
        <div class="form-grid tight two">
          <label class="field">Total credit line<input name="creditLimit" type="number" inputmode="decimal" min="0" step="0.01" value="${a?.creditLimit ?? ''}" placeholder="0.00"></label>
          <label class="field">Interest rate (APR %)<input name="apr" type="number" inputmode="decimal" min="0" step="0.01" value="${a?.apr ?? ''}" placeholder="e.g. 24.99"></label>
          <label class="field">Monthly periodic rate (%)<input name="monthlyRate" type="number" inputmode="decimal" min="0" step="any" value="${a?.monthlyRate ?? ''}" placeholder="e.g. 2.08"></label>
          <label class="field">Minimum payment<input name="minPayment" type="number" inputmode="decimal" min="0" step="0.01" value="${a?.minPayment ?? ''}" placeholder="0.00"></label>
          <label class="field">Monthly fee<input name="monthlyFee" type="number" inputmode="decimal" min="0" step="0.01" value="${a?.monthlyFee ?? ''}" placeholder="0.00"></label>
          <label class="field">Due day of month<input name="dueDay" type="number" inputmode="numeric" min="1" max="31" value="${a?.dueDay ?? ''}" placeholder="1–31"></label>
        </div>
        <p class="muted small">Amount available is worked out for you: credit line minus amount used.</p>
      </div>
      <label class="field">Note<input name="note" maxlength="200" value="${escapeHtml(a?.note || '')}" placeholder="Optional"></label>`,
    onOpen(form, close) {
      const el = form.elements;
      el.type.addEventListener('change', () => {
        form.querySelector('[data-credit]').hidden = el.type.value !== 'credit';
        form.querySelector('[data-bal-label]').textContent = el.type.value === 'credit' ? 'Amount used right now' : 'Balance right now';
      });
      form.querySelector('[data-delete]')?.addEventListener('click', () => {
        if (!confirm(`Delete the account "${a.name}"?`)) return;
        close();
        store.remove('accounts', a.id);
        toast('Account deleted');
      });
      form.querySelector('[data-archive]')?.addEventListener('click', () => {
        close();
        store.patch('accounts', a.id, { archived: !a.archived });
        toast(a.archived ? 'Account restored' : 'Account archived');
      });
    },
    onSubmit(form) {
      const el = form.elements;
      const name = el.name.value.trim();
      if (!name) return 'Enter a name.';
      const num = (x) => (x.value === '' ? null : Number(x.value));
      const data = {
        name,
        type: el.type.value,
        creditLimit: num(el.creditLimit),
        apr: num(el.apr),
        monthlyRate: num(el.monthlyRate),
        minPayment: num(el.minPayment),
        dueDay: num(el.dueDay),
        monthlyFee: num(el.monthlyFee),
        note: el.note.value.trim(),
      };
      if (data.dueDay != null && !(data.dueDay >= 1 && data.dueDay <= 31)) return 'Due day should be between 1 and 31.';
      const current = Number(el.balance.value) || 0;
      if (a) {
        store.update((st) => {
          const acc = st.accounts.find((x) => x.id === a.id);
          Object.assign(acc, data);
          acc.startingBalance = startingBalanceFor(st, acc, current);
        });
        toast('Account saved');
        askAboutBlanks(store, 'account', a.id);
      } else {
        const newId = uid();
        store.update((st) => {
          const acc = { id: newId, ...data, archived: false, createdAt: new Date().toISOString(), startingBalance: 0 };
          st.accounts.push(acc);
          acc.startingBalance = startingBalanceFor(st, acc, current);
        });
        toast('Account added');
        askAboutBlanks(store, 'account', newId);
      }
      return undefined;
    },
  });
}

// ================= Categories =================
function categoryDialog(store, cat, { onSaved } = {}) {
  const s = store.state;
  const used = cat && s.transactions.some((t) => expenseParts(t).some((p) => p.category === cat.id));
  const amount = cat ? budgetFor(s, cat.id, ui.month) : '';
  let extra = '';
  if (cat && !cat.auto) extra = used ? `<button type="button" class="btn danger" data-archive>${cat.archived ? 'Restore' : 'Archive'}</button>` : '<button type="button" class="btn danger" data-delete>Delete</button>';
  openDialog({
    title: cat ? cat.name : 'New category',
    submitLabel: cat ? 'Save' : 'Add category',
    extraButtons: extra,
    body: `
      ${cat?.auto ? '' : `<label class="field">Category name<input name="name" required maxlength="40" value="${escapeHtml(cat?.name || '')}"></label>`}
      <label class="field">Monthly budget
        <input name="budget" type="number" inputmode="decimal" min="0" step="0.01" value="${amount || ''}" placeholder="0.00">
      </label>
      <p class="muted small">Applies from ${monthLabel(ui.month)} onward. Earlier months keep their budgets.</p>`,
    onOpen(form, close) {
      form.querySelector('[data-delete]')?.addEventListener('click', () => {
        if (!confirm(`Delete the category "${cat.name}"?`)) return;
        close();
        store.update((st) => {
          st.categories = st.categories.filter((c) => c.id !== cat.id);
          delete st.budgetHistory[cat.id];
        });
      });
      form.querySelector('[data-archive]')?.addEventListener('click', () => {
        close();
        store.update((st) => { st.categories.find((c) => c.id === cat.id).archived = !cat.archived; });
      });
    },
    onSubmit(form) {
      const el = form.elements;
      const b = el.budget.value === '' ? 0 : Number(el.budget.value);
      if (!(b >= 0)) return 'Enter a budget of 0 or more.';
      const name = cat?.auto ? cat.name : el.name.value.trim();
      if (!name) return 'Enter a category name.';
      if (s.categories.some((c) => c.id !== cat?.id && c.name.toLowerCase() === name.toLowerCase())) return 'That category already exists.';
      let savedId = cat?.id;
      store.update((st) => {
        let c = cat && st.categories.find((x) => x.id === cat.id);
        if (!c) {
          c = { id: uid(), name };
          savedId = c.id;
          const firstAuto = st.categories.findIndex((x) => x.auto);
          st.categories.splice(firstAuto < 0 ? st.categories.length : firstAuto, 0, c);
        }
        c.name = name;
        setBudget(st, c.id, ui.month, b);
      });
      toast(cat ? 'Budget saved' : `Added ${name}`);
      onSaved?.(savedId);
      return undefined;
    },
  });
}

// ================= Events =================
function bind(main, store, tab) {
  const rerender = () => renderMoney(main, store, tab);
  main.onclick = (ev) => {
    const btn = ev.target.closest('[data-action]');
    if (!btn || !main.contains(btn)) return undefined;
    if (tab === 'review') {
      const r = reviewClick(store, btn);
      if (r === true) return rerender();
      if (r === false) return undefined;
    }
    const s = store.state;
    const id = btn.dataset.id;
    switch (btn.dataset.action) {
      case 'add-tx': return openTransactionDialog(store, { preset: tab === 'accounts' ? {} : {} });
      case 'edit-tx':
        if (duplicateIds(s).has(id)) return reviewDuplicates(store, id);
        return openTransactionDialog(store, { tx: s.transactions.find((t) => t.id === id) });
      case 'toggle-note':
        if (ui.openNotes.has(id)) ui.openNotes.delete(id); else ui.openNotes.add(id);
        return rerender();
      case 'month-prev': ui.month = shiftMonth(ui.month, -1); return rerender();
      case 'month-next': ui.month = shiftMonth(ui.month, 1); return rerender();
      case 'month-today': ui.month = monthKey(new Date()); return rerender();
      case 'import-csv': return openCsvImport(store, ui.account !== 'all' ? ui.account : undefined);
      case 'bank-files': return openBankFiles(store);
      case 'add-account': return accountDialog(store);
      case 'edit-account': return accountDialog(store, s.accounts.find((a) => a.id === id));
      case 'transfer': return openTransactionDialog(store, { preset: { type: 'transfer' } });
      case 'add-category': return categoryDialog(store);
      case 'edit-category': return categoryDialog(store, s.categories.find((c) => c.id === id));
      case 'goto-auto':
        location.hash = btn.dataset.auto === 'debt' ? '#/debt' : '#/bills';
        return undefined;
      default: return undefined;
    }
  };
  // Transactions stays the way you left it while the screen redraws.
  const drop = main.querySelector('.tx-drop');
  if (drop) drop.ontoggle = () => { ui.txOpen = drop.open; };
  main.onchange = (ev) => {
    if (tab === 'review' && reviewChange(store, ev.target)) { rerender(); return; }
    if (ev.target.id === 'f-account') { ui.account = ev.target.value; rerender(); }
    if (ev.target.id === 'f-type') { ui.type = ev.target.value; rerender(); }
  };
  main.oninput = (ev) => {
    if (ev.target.id === 'f-search') {
      ui.search = ev.target.value;
      main.querySelector('#tx-list').innerHTML = txList(store.state);
    }
  };
}

registerFixer('account', accountDialog);
registerFixer('category', categoryDialog);
