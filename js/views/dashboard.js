import { formatDate, daysSince, money, escapeHtml } from '../utils.js';
import { periodRange, clockTime, addDays, startOfDay, dayKey, shortDate } from '../dates.js';
import { totals, fmtHours } from '../timecalc.js';
import { progress, statusChip } from '../ui.js';
import { openTransactionDialog } from '../txdialog.js';
import { netAmount } from '../refunds.js';
import { groceryFigures } from '../finance.js';
import { openDialog } from '../dialog.js';
import {
  monthKey, monthRange, monthLabel, moneyLeft, goalPlan, totalDebt, schedule, budgetRows, workAccounts,
  goalStatus, parseDate, balance, occurrences,
} from '../finance.js';
import { inRange } from '../dates.js';
import { payOccurrence, recurringDialog } from './bills.js';
import { repeatingSuggestions } from '../repeating.js';
import { versionLabel } from '../version.js';
import { activeReminders, duePayments, markedNotPaid, answerPaid, openPayForm, openFix, duplicateGroups, reviewDuplicates } from '../attention.js';

const WEEKDAY = (n) => new Date(2026, 0, 4 + n).toLocaleDateString(undefined, { weekday: 'long' });

const listJoin = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

const shortDay = (k) => shortDate(k);
const FREQ_WORDS = { weekly: 'Every week', biweekly: 'Every 2 weeks', monthly: 'Every month', yearly: 'Every year' };

// How much you spent on groceries, how much Grocery Money came in, and what's left, for this week or month.
function openGroceries(store, now) {
  const draw = (which) => {
    const s = store.state;
    const range = which === 'week' ? periodRange('week', now, s.settings.weekStart) : monthRange(monthKey(now));
    const g = groceryFigures(s, range);
    const label = which === 'week' ? `This week (${shortDate(range.start)} – ${shortDate(addDays(range.end, -1))})` : 'This month';
    return `
      <div class="segmented full" role="radiogroup" aria-label="Period">
        ${[['month', 'This month'], ['week', 'This week']].map(([v, l]) => `<label class="seg-radio"><input type="radio" name="gperiod" value="${v}" ${which === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}
      </div>
      <p class="muted small" style="margin-top:10px">${escapeHtml(label)}</p>
      <div class="split-total"><span>Total spent on groceries</span><strong>${money(g.spent)}</strong></div>
      <div class="split-total"><span>Grocery Money given to you</span><strong>&minus;${money(g.received)}</strong></div>
      <div class="split-total"><span><strong>Groceries after Grocery Money</strong></span><strong>${money(g.net)}</strong></div>
      ${g.deposits.length ? `<div class="muted small" style="margin-top:10px">${g.deposits.map((t) => `${shortDate(t.date)}: ${money(t.amount)}`).join(' · ')}</div>` : '<p class="muted small" style="margin-top:10px">No Grocery Money recorded in this period.</p>'}`;
  };
  openDialog({
    title: 'Groceries',
    submitLabel: 'Done',
    cancelLabel: null,
    body: `<div data-g>${draw('month')}</div>`,
    onOpen(form) {
      form.addEventListener('change', (e) => {
        if (e.target.name === 'gperiod') form.querySelector('[data-g]').innerHTML = draw(e.target.value);
      });
    },
    onSubmit: () => undefined,
  });
}

export function renderDashboard(main, store) {
  const s = store.state;
  const now = new Date();
  const mKey = monthKey(now);
  const lastBackup = s.settings.lastBackupAt;
  const hasData = s.projects.length || s.timeEntries.length || s.accounts.length || s.transactions.length || s.recurring.length || s.debts.length;
  const needsBackup = hasData && daysSince(lastBackup) > 7;
  const timer = s.activeTimer;
  const timerProject = timer && s.projects.find((p) => p.id === timer.projectId);

  const ml = moneyLeft(s, mKey);
  const plan = goalPlan(s, mKey);
  const week = totals(s.timeEntries, periodRange('week', now, s.settings.weekStart));
  const range = monthRange(mKey);
  const spent = s.transactions.reduce((a, t) => a + (t.type === 'expense' && inRange(parseDate(t.date), range) ? netAmount(s, t) : 0), 0) - groceryFigures(s, range).credit;
  const grocery = groceryFigures(s, range);
  const debt = totalDebt(s);
  const due = schedule(s, { start: addDays(startOfDay(now), -60), end: addDays(startOfDay(now), 8) }, ['bill', 'subscription'])
    .filter((o) => !o.paid);
  const dueSoonTotal = due.reduce((a, o) => a + (Number(o.item.amount) || 0), 0);
  const overdue = due.filter((o) => o.status === 'overdue');
  const budgetAlerts = budgetRows(s, mKey).filter((r) => !r.cat.auto && r.budget > 0 && r.spent / r.budget >= 0.9);
  // Cards that have been set up but still have no interest rate (needed for the payoff plan).
  const noRate = s.accounts.filter((a) => a.type === 'credit' && !a.archived && (a.apr === null || a.apr === undefined || a.apr === '')
    && (Number(a.creditLimit) > 0 || balance(s, a) > 0));
  const reminders = activeReminders(s);
  const remindedApr = new Set(reminders.filter((r) => r.kind === 'account' && r.fields.includes('apr')).map((r) => r.itemId));
  const rateAlerts = noRate.filter((a) => !remindedApr.has(a.id));
  const toCheck = s.imports.length;
  // Bills due today or earlier: unanswered ones are asked in their own section; ones you said
  // aren't paid yet go under Needs attention.
  const dueNow = duePayments(s);
  const toConfirm = dueNow.filter((o) => !o.item.autopay && !markedNotPaid(o));
  const unpaid = dueNow.filter((o) => markedNotPaid(o));
  const dupes = duplicateGroups(s);
  const rep = repeatingSuggestions(s);
  const work = workAccounts(s).filter((w) => w.balance > 0.005);
  const transferDay = s.settings.transferDay;
  const isTransferDay = transferDay != null && now.getDay() === Number(transferDay);
  const goals = s.savingsGoals.map((g) => goalStatus(s, g));
  const saved = goals.reduce((a, g) => a + g.saved, 0);
  const target = goals.reduce((a, g) => a + g.target, 0);
  const w = plan.current;

  const today = shortDate(now);

  main.innerHTML = `
    <header class="page-header">
      <p class="eyebrow">${today}</p>
      <h1>Overview</h1>
    </header>

    ${needsBackup ? `
      <section class="card notice" role="note">
        <div>
          <strong>Back up your data</strong>
          <p class="muted">Your data is only on this device. Last backup: ${lastBackup ? formatDate(lastBackup) : 'never'}.</p>
        </div>
        <a class="btn" href="#/settings">Back up</a>
      </section>` : ''}

    ${timer ? `
      <a class="card notice running-notice" href="#/time">
        <div>
          <strong>Stopwatch ${timer.pausedAt ? 'paused' : 'running'}</strong>
          <p class="muted">${escapeHtml(timerProject?.name || 'Project')} · started ${clockTime(timer.start)}</p>
        </div>
        <span class="btn secondary">Open</span>
      </a>` : ''}

    ${work.map((x) => `
      <section class="card notice ${isTransferDay ? 'transfer-day' : 'quiet'}">
        <div>
          <strong>${isTransferDay ? 'Transfer day: move your earnings' : `Waiting in ${escapeHtml(x.account.name)}`}</strong>
          <p class="muted">${money(x.balance)} in ${escapeHtml(x.account.name)}${transferDay != null && !isTransferDay ? ` · transfer on ${WEEKDAY(Number(transferDay))}` : ''}</p>
        </div>
        <button class="btn${isTransferDay ? '' : ' secondary'}" type="button" data-action="transfer-work" data-id="${x.account.id}">Transfer</button>
      </section>`).join('')}

    <a class="card hero link-card" href="#/money/budget">
      <span class="stat-label">Money left this month</span>
      <span class="hero-value${ml.left < 0 ? ' negative' : ''}">${ml.left < 0 ? '&minus;' : ''}${money(Math.abs(ml.left))}</span>
      <span class="muted small">${money(ml.income)} income${ml.expected ? ` (incl. ${money(ml.expected)} still expected)` : ''} &minus; ${money(ml.planned)} planned for bills, budgets, debt &amp; savings</span>
      ${ml.goalRemaining > 0 ? `<span class="small hero-goal">${ml.ifGoalMet < 0 ? '&minus;' : ''}${money(Math.abs(ml.ifGoalMet))} if you reach your monthly goal</span>` : ''}
    </a>

    ${plan.goal ? `
      <a class="card link-card" href="#/time">
        <div class="goal-month-row"><strong>Weekly goal</strong><span>${w ? `${money(w.earned)} / ${money(w.goal)}` : ''}</span></div>
        ${w ? progress(w.goal ? w.earned / w.goal : 1, w.earned >= w.goal ? 'ok' : 'neutral', 'Weekly goal progress') : ''}
        <div class="goal-month-row small muted"><span>${monthLabel(mKey, { month: 'long' })}: ${money(plan.earned)} of ${money(plan.goal)}</span>${plan.extra ? `<span>+ ${money(plan.extra)} extra</span>` : ''}</div>
      </a>` : ''}

    ${unpaid.length || budgetAlerts.length || rateAlerts.length || reminders.length || toCheck || dupes.length ? `
      <section class="card alerts" role="note">
        <h2>Needs attention</h2>
        <ul class="alert-list">
          ${unpaid.map((o) => `<li><span class="chip over"><span aria-hidden="true">!</span> ${o.status === 'overdue' ? 'Overdue' : 'Not paid'}</span> <button type="button" class="link-like" data-action="pay-now" data-id="${o.item.id}" data-date="${dayKey(o.date)}">${escapeHtml(o.item.name)} · ${money(o.item.amount)} ${o.days < 0 ? 'was' : 'is'} due ${o.days === 0 ? 'today' : shortDate(o.date)}. Tap to record it once paid</button></li>`).join('')}
          ${dupes.map((g) => `<li><span class="chip warn">Duplicate?</span> <button type="button" class="link-like" data-action="dupes" data-id="${g[0].id}">${escapeHtml(g[0].payee)} · ${money(g[0].amount)} on ${shortDate(g[0].date)} is entered ${g.length} times</button></li>`).join('')}
          ${budgetAlerts.map((r) => `<li><span class="chip ${r.spent > r.budget ? 'over' : 'warn'}">${r.spent > r.budget ? '<span aria-hidden="true">!</span> Over budget' : 'Almost used'}</span> ${escapeHtml(r.cat.name)} · ${money(r.spent)} of ${money(r.budget)}</li>`).join('')}
          ${toCheck ? `<li><span class="chip warn">Review</span> <a href="#/money/review">${toCheck} imported transaction${toCheck === 1 ? '' : 's'} to check categories</a></li>` : ''}
          ${rateAlerts.map((a) => `<li><span class="chip warn">Missing</span> <button type="button" class="link-like" data-action="fix" data-kind="account" data-id="${a.id}" data-fields="apr">${escapeHtml(a.name)}: look up the interest rate (APR) and add it</button></li>`).join('')}
          ${reminders.map((r) => `<li><span class="chip warn">Reminder</span> <button type="button" class="link-like" data-action="fix" data-kind="${r.kind}" data-id="${r.itemId}" data-fields="${r.fields.join(',')}">${escapeHtml(r.item.name)}: fill in ${escapeHtml(listJoin(r.labels.map((l) => l.toLowerCase())))}</button></li>`).join('')}
        </ul>
      </section>` : ''}

    ${toConfirm.length ? `
      <section class="card paid-section">
        <h2>Has this payment been completed?</h2>
        <p class="muted small">Bills and subscriptions that were due. Yes records the payment, No moves it to Needs attention, Update details opens the bill.</p>
        <div class="paid-list">
          ${toConfirm.map((o) => `
            <div class="paid-row">
              <div class="paid-info">
                <strong>${escapeHtml(o.item.name)}</strong>
                <span class="paid-row-amt">${money(o.item.amount)}</span>
                <span class="muted small block">${o.days === 0 ? 'Due today' : `${o.status === 'overdue' ? 'Was due' : 'Due'} ${shortDate(o.date)}`}${o.item.accountId ? ` · ${escapeHtml(s.accounts.find((a) => a.id === o.item.accountId)?.name || '')}` : ''}</span>
              </div>
              <div class="paid-buttons" role="group" aria-label="Has ${escapeHtml(o.item.name)} been paid?">
                <button type="button" class="btn" data-action="paid-yes" data-id="${o.item.id}" data-date="${dayKey(o.date)}">Yes</button>
                <button type="button" class="btn secondary" data-action="paid-no" data-id="${o.item.id}" data-date="${dayKey(o.date)}">No</button>
                <button type="button" class="btn secondary" data-action="paid-update" data-id="${o.item.id}" data-date="${dayKey(o.date)}">Update details</button>
              </div>
            </div>`).join('')}
        </div>
      </section>` : ''}

    ${rep.add.length || rep.update.length ? `
      <section class="card paid-section">
        <h2>Repeating charges</h2>
        <p class="muted small">These look like they come back on a schedule.</p>
        <div class="paid-list">
          ${rep.update.map((u) => `
            <div class="paid-row">
              <div class="paid-info">
                <strong>Update ${escapeHtml(u.item.name)}?</strong>
                <span class="muted small block">Your ${u.item.kind === 'subscription' ? 'subscription' : 'bill'} is missing ${u.missing.join(' and ')}. Use the ${shortDay(u.last.date)} charge: ${money(u.last.amount)}${u.last.accountId ? ` from ${escapeHtml(s.accounts.find((a) => a.id === u.last.accountId)?.name || '')}` : ''}.</span>
              </div>
              <div class="paid-buttons" role="group" aria-label="Update ${escapeHtml(u.item.name)}?">
                <button type="button" class="btn" data-action="rep-update" data-id="${u.item.id}">Update</button>
                <button type="button" class="btn secondary" data-action="rep-later" data-id="${u.item.id}">Not now</button>
              </div>
            </div>`).join('')}
          ${rep.add.map((a) => {
            const kinds = a.kind === 'subscription' ? ['subscription', 'bill'] : ['bill', 'subscription'];
            return `
            <div class="paid-row">
              <div class="paid-info">
                <strong>${escapeHtml(a.name)}</strong>
                <span class="paid-row-amt">${money(a.last.amount)}</span>
                <span class="muted small block">${FREQ_WORDS[a.fills.frequency]} · ${a.count} charges, last ${shortDay(a.last.date)}. Add it as a subscription or bill?</span>
              </div>
              <div class="paid-buttons" role="group" aria-label="Add ${escapeHtml(a.name)} as a subscription or bill?">
                ${kinds.map((k, i) => `<button type="button" class="btn${i ? ' secondary' : ''}" data-action="rep-add" data-key="${escapeHtml(a.key)}" data-kind="${k}">${k === 'bill' ? 'Bill' : 'Subscription'}</button>`).join('')}
                <button type="button" class="btn secondary" data-action="rep-no" data-key="${escapeHtml(a.key)}">Not repeating</button>
              </div>
            </div>`;
          }).join('')}
        </div>
      </section>` : ''}

    <div class="stat-grid">
      <a class="card stat" href="#/time">
        <span class="stat-label">Hours this week</span>
        <span class="stat-value">${fmtHours(week.hours)}</span>
        <span class="muted small">${money(week.earned)} earned</span>
      </a>
      <a class="card stat" href="#/money">
        <span class="stat-label">Spent this month</span>
        <span class="stat-value">${money(spent)}</span>
        <span class="muted small">Expenses</span>
      </a>
      <button type="button" class="card stat stat-button" data-action="groceries">
        <span class="stat-label">Groceries this month</span>
        <span class="stat-value">${money(grocery.net)}</span>
        <span class="muted small">${grocery.received ? `${money(grocery.spent)} spent − ${money(grocery.received)} Grocery Money` : 'Tap for details'}</span>
      </button>
      <a class="card stat" href="#/bills">
        <span class="stat-label">Bills due in 7 days</span>
        <span class="stat-value">${money(dueSoonTotal)}</span>
        <span class="muted small">${due.length} unpaid${overdue.length ? ` · ${overdue.length} overdue` : ''}</span>
      </a>
      <a class="card stat" href="#/debt">
        <span class="stat-label">Total debt</span>
        <span class="stat-value">${money(debt.total)}</span>
        <span class="muted small">${money(debt.cards)} on cards</span>
      </a>
      <a class="card stat" href="#/money/savings">
        <span class="stat-label">Savings goals</span>
        <span class="stat-value">${money(saved)}</span>
        <span class="muted small">${target ? `of ${money(target)}` : 'No goals yet'}</span>
      </a>
    </div>

    ${due.length ? `
      <section class="card">
        <div class="card-head"><h2>Coming up</h2><a class="btn-link" href="#/bills">All bills</a></div>
        ${due.slice(0, 6).map((o) => `
          <button type="button" class="entry-row" data-action="pay" data-id="${o.item.id}" data-date="${dayKey(o.date)}">
            <span class="date-badge" aria-hidden="true"><strong>${o.date.getDate()}</strong><span>${o.date.toLocaleDateString(undefined, { weekday: 'short' })}</span></span>
            <span class="entry-main"><span class="entry-title">${escapeHtml(o.item.name)}</span><span class="entry-sub muted">Tap to mark paid</span></span>
            <span class="entry-nums"><span>${money(o.item.amount)}</span>${statusChip(o.status)}</span>
          </button>`).join('')}
      </section>` : ''}

    ${hasData ? '' : `
      <section class="card empty">
        <p class="eyebrow">Getting started</p>
        <ol class="steps">
          <li>Add your accounts and credit cards under <a href="#/money/accounts">Money › Accounts</a>.</li>
          <li>Add your projects and pay rates under <a href="#/time">Time</a>, and set a monthly goal.</li>
          <li>Add bills, subscriptions and scheduled income under <a href="#/bills">Bills</a>.</li>
          <li>Add loans, medical bills and other debts under <a href="#/debt">Debt</a>.</li>
          <li>Set spending budgets under <a href="#/money/budget">Money › Budget</a>.</li>
        </ol>
        <p class="muted small">Have a setup file? Go to <a href="#/settings">Settings</a> › Import setup file.</p>
      </section>`}

    <p class="app-version">${versionLabel()}</p>
  `;

  main.onclick = (ev) => {
    const btn = ev.target.closest('[data-action]');
    if (!btn || !main.contains(btn)) return;
    const st = store.state;
    if (btn.dataset.action === 'groceries') { openGroceries(store, now); return; }
    if (btn.dataset.action === 'transfer-work') {
      const from = st.accounts.find((a) => a.id === btn.dataset.id);
      const to = st.accounts.find((a) => a.type === 'checking' && !a.archived);
      const amount = work.find((x) => x.account.id === from.id)?.balance;
      openTransactionDialog(store, { title: `Transfer from ${from.name}`, preset: { type: 'transfer', accountId: from.id, toAccountId: to?.id, amount } });
    }
    if (btn.dataset.action === 'fix') openFix(store, btn.dataset.kind, btn.dataset.id, btn.dataset.fields.split(',').filter(Boolean));
    const item = btn.dataset.id && st.recurring.find((r) => r.id === btn.dataset.id);
    if (btn.dataset.action === 'paid-yes') answerPaid(store, item, btn.dataset.date, 'yes');
    if (btn.dataset.action === 'paid-no') answerPaid(store, item, btn.dataset.date, 'no');
    if (btn.dataset.action === 'paid-update') answerPaid(store, item, btn.dataset.date, 'update');
    if (btn.dataset.action === 'pay-now') openPayForm(store, item, btn.dataset.date);
    if (btn.dataset.action === 'dupes') reviewDuplicates(store, btn.dataset.id);
    if (btn.dataset.action === 'pay') payOccurrence(store, item, btn.dataset.date);
    // Repeating charges
    // Each past charge counts as the payment for the closest due date (paid Dec 2 for a bill due Dec 1).
    const link = (ids) => (recId) => store.update((d) => {
      const r = d.recurring.find((x) => x.id === recId);
      const half = { weekly: 3, biweekly: 7, monthly: 15, yearly: 60 }[r?.frequency] || 15;
      for (const t of d.transactions) {
        if (!ids.includes(t.id)) continue;
        const day = new Date(`${t.date}T00:00`);
        const near = r ? occurrences(r, { start: addDays(day, -half), end: addDays(day, half + 1) })
          .sort((x, y) => Math.abs(x - day) - Math.abs(y - day))[0] : null;
        t.recurringId = recId;
        t.dueDate = near ? dayKey(near) : t.date;
      }
    });
    const skip = (k) => store.update((d) => { d.settings.notRecurring = [...(d.settings.notRecurring || []), k]; });
    if (btn.dataset.action === 'rep-add') {
      const a = rep.add.find((x) => x.key === btn.dataset.key);
      recurringDialog(store, null, { kind: btn.dataset.kind, name: a.name, ...a.fills }, { onSaved: link(a.ids) });
    }
    if (btn.dataset.action === 'rep-no') skip(btn.dataset.key);
    if (btn.dataset.action === 'rep-update') {
      const u = rep.update.find((x) => x.item.id === item.id);
      const filled = { ...item };
      if (u.missing.includes('amount')) filled.amount = u.fills.amount;
      if (u.missing.includes('account')) filled.accountId = u.fills.accountId;
      recurringDialog(store, filled, {}, { onSaved: link(u.ids) });
    }
    if (btn.dataset.action === 'rep-later') skip(`upd:${item.id}`);
  };
}
