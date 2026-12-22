import { uid, escapeHtml, money, toast } from '../utils.js';
import { registerFixer, askAboutBlanks } from '../attention.js';
import { openDialog } from '../dialog.js';
import { monthNav, statusChip, options } from '../ui.js';
import { openTransactionDialog } from '../txdialog.js';
import { addDays, startOfWeek, dayKey, shortDate } from '../dates.js';
import {
  monthKey, monthRange, shiftMonth, monthLabel, schedule, monthlyCost, FREQUENCIES, RECURRING_KINDS, today, paidSoFar, parseDate, coveredDates, isRunning,
} from '../finance.js';
import { ordinal } from './money.js';

const ui = { month: monthKey(new Date()), view: 'list' };
const WEEKDAYS = Array.from({ length: 7 }, (_, i) => new Date(2026, 0, 4 + i).toLocaleDateString(undefined, { weekday: 'long' }));

export function renderBills(main, store) {
  const s = store.state;
  const range = monthRange(ui.month);
  const occ = schedule(s, range);
  const bills = occ.filter((o) => o.item.kind === 'bill');
  const subsOcc = occ.filter((o) => o.item.kind === 'subscription');
  const income = occ.filter((o) => o.item.kind === 'income');
  const sum = (list, paid) => list.filter((o) => paid == null || !!o.paid === paid).reduce((a, o) => a + (Number(o.item.amount) || 0), 0);
  const subsActive = s.recurring.filter((r) => r.kind === 'subscription' && r.active !== false);
  const subsMonthly = subsActive.reduce((a, r) => a + monthlyCost(r), 0);
  const owed = [...bills, ...subsOcc];
  // Part payments (rent paid in pieces) count toward what's been paid.
  const parts = owed.reduce((a, o) => a + (o.paid ? 0 : Math.min(o.part || 0, Number(o.item.amount) || 0)), 0);

  main.innerHTML = `
    <header class="page-header page-header-row">
      <h1>Bills</h1>
      <button class="btn" type="button" data-action="add-recurring">Add</button>
    </header>

    <div class="filters">
      ${monthNav(ui.month)}
      <div class="segmented" role="group" aria-label="View">
        <button type="button" class="seg${ui.view === 'list' ? ' active' : ''}" aria-pressed="${ui.view === 'list'}" data-action="view" data-view="list">List</button>
        <button type="button" class="seg${ui.view === 'calendar' ? ' active' : ''}" aria-pressed="${ui.view === 'calendar'}" data-action="view" data-view="calendar">Calendar</button>
      </div>
    </div>

    <div class="stat-grid three">
      <div class="card stat"><span class="stat-label">Due this month</span><span class="stat-value">${money(sum(owed))}</span><span class="muted small">${money(sum(owed, true) + parts)} paid · ${money(sum(owed, false) - parts)} left</span></div>
      <div class="card stat"><span class="stat-label">Subscriptions</span><span class="stat-value">${money(subsMonthly)}<span class="unit">/mo</span></span><span class="muted small">${money(subsMonthly * 12)} a year</span></div>
      <div class="card stat"><span class="stat-label">Scheduled income</span><span class="stat-value">${money(sum(income))}</span><span class="muted small">${money(sum(income, true))} received</span></div>
    </div>

    ${!s.recurring.length ? `
      <section class="card">
        <h2>Get started</h2>
        <p class="muted">Add your bills (like rent), subscriptions, and any income that arrives on a schedule. Each month they show up here automatically with their due dates.</p>
      </section>` : ui.view === 'list' ? listView(s, occ) : calendarView(s, occ, range)}

    ${manageSection(s)}
  `;
  bind(main, store);
}

function occRow(o) {
  const income = o.item.kind === 'income';
  const status = o.paid ? (income ? 'received' : 'paid') : income && o.status === 'overdue' ? 'upcoming' : o.status;
  return `
    <div class="bill-row ${o.paid ? 'is-paid' : ''}">
      <button type="button" class="entry-row" data-action="occ" data-id="${o.item.id}" data-date="${dayKey(o.date)}">
        <span class="date-badge" aria-hidden="true"><strong>${o.date.getDate()}</strong><span>${o.date.toLocaleDateString(undefined, { weekday: 'short' })}</span></span>
        <span class="entry-main">
          <span class="entry-title">${escapeHtml(o.item.name)}</span>
          <span class="entry-sub muted">${RECURRING_KINDS[o.item.kind]}${o.item.autopay ? ' · autopay' : ''} · ${shortDate(o.date)}${o.part ? ` · ${money(o.part)} paid so far` : ''}</span>
        </span>
        <span class="entry-nums"><span>${income ? '+' : ''}${money(o.paid ? o.paid.amount : o.item.amount)}</span>${statusChip(status)}</span>
      </button>
    </div>`;
}

function listView(s, occ) {
  if (!occ.length) return `<section class="card"><p class="muted">Nothing due in ${monthLabel(ui.month)}.</p></section>`;
  const unpaid = occ.filter((o) => !o.paid);
  const paid = occ.filter((o) => o.paid);
  return `
    <section class="card">
      <h2>${monthLabel(ui.month)}</h2>
      <p class="muted small">Tap an item to mark it paid or received.</p>
      ${unpaid.map(occRow).join('') || '<p class="muted">Everything is paid. &#127881;</p>'}
      ${paid.length ? `<h3 class="sub-head">Done</h3>${paid.map(occRow).join('')}` : ''}
    </section>`;
}

function calendarView(s, occ, range) {
  const ws = s.settings.weekStart;
  const first = startOfWeek(range.start, ws);
  const cells = [];
  for (let d = first; d < range.end || cells.length % 7; d = addDays(d, 1)) cells.push(d);
  const byDay = {};
  for (const o of occ) (byDay[dayKey(o.date)] ||= []).push(o);
  const todayKey = today();
  return `
    <section class="card">
      <div class="calendar" role="grid" aria-label="${monthLabel(ui.month)}">
        ${cells.slice(0, 7).map((d) => `<div class="cal-head" role="columnheader">${d.toLocaleDateString(undefined, { weekday: 'narrow' })}</div>`).join('')}
        ${cells.map((d) => {
          const k = dayKey(d);
          const items = byDay[k] || [];
          const inMonth = d >= range.start && d < range.end;
          return `
            <div class="cal-cell${inMonth ? '' : ' out'}${k === todayKey ? ' today' : ''}" role="gridcell">
              <span class="cal-day">${d.getDate()}</span>
              ${items.map((o) => {
                const st = o.paid ? 'paid' : o.item.kind === 'income' ? 'income' : o.status;
                return `<button type="button" class="cal-item ${st}" data-action="occ" data-id="${o.item.id}" data-date="${k}" title="${escapeHtml(`${o.item.name} ${money(o.item.amount)}`)}">${o.paid ? '&#10003; ' : ''}${escapeHtml(o.item.name)}</button>`;
              }).join('')}
            </div>`;
        }).join('')}
      </div>
      <p class="muted small cal-legend"><span class="chip ok">&#10003; Paid</span> <span class="chip warn">Due soon</span> <span class="chip over">! Overdue</span> <span class="chip income">Income</span></p>
    </section>`;
}

function describe(item) {
  const f = item.frequency || 'monthly';
  if (f === 'monthly') return `${item.kind === 'income' ? 'Arrives' : 'Due'} the ${ordinal(item.dueDay || 1)} of each month`;
  if (f === 'weekly') return `Every ${WEEKDAYS[Number(item.weekday) || 0]}`;
  if (f === 'biweekly') return 'Every 2 weeks';
  const m = new Date(2026, (Number(item.month) || 1) - 1, 1).toLocaleDateString(undefined, { month: 'long' });
  return `Every year on ${m} ${item.dueDay || 1}`;
}

function manageSection(s) {
  const group = (kinds, title) => {
    const list = s.recurring.filter((r) => kinds.includes(r.kind));
    if (!list.length) return '';
    return `
      <h3 class="sub-head">${title}</h3>
      ${list.map((r) => `
        <button type="button" class="entry-row" data-action="edit-recurring" data-id="${r.id}">
          <span class="entry-main">
            <span class="entry-title">${escapeHtml(r.name)}${r.active === false ? ' <span class="muted">(paused)</span>' : ''}</span>
            <span class="entry-sub muted">${Number(r.amount) > 0 ? `${describe(r)}${r.autopay ? ' · autopay' : ''}` : '<span class="text-warn">Tap to set the amount and due date</span>'}</span>
          </span>
          <span class="entry-nums"><span>${money(r.amount)}</span><span class="muted small">${FREQUENCIES[r.frequency || 'monthly'].toLowerCase()}</span></span>
        </button>`).join('')}`;
  };
  if (!s.recurring.length) return '';
  return `
    <section class="card">
      <div class="card-head"><h2>Manage</h2><button class="btn secondary" type="button" data-action="add-recurring">Add</button></div>
      ${group(['bill'], 'Bills')}
      ${group(['subscription'], 'Subscriptions')}
      ${group(['income'], 'Scheduled income')}
    </section>`;
}

export function recurringDialog(store, item, defaults = {}, { onSaved } = {}) {
  const s = store.state;
  const v = { kind: 'bill', frequency: 'monthly', dueDay: 1, active: true, ...defaults, ...(item || {}) };
  const accts = s.accounts.filter((a) => !a.archived);
  openDialog({
    title: item ? `Edit ${item.name}` : 'Add bill, subscription or income',
    submitLabel: item ? 'Save' : 'Add',
    extraButtons: item ? '<button type="button" class="btn danger" data-delete>Delete</button>' : '',
    body: `
      <div class="segmented full" role="radiogroup" aria-label="Kind">
        ${Object.entries(RECURRING_KINDS).map(([id, l]) => `<label class="seg-radio"><input type="radio" name="kind" value="${id}" ${v.kind === id ? 'checked' : ''}><span>${id === 'income' ? 'Income' : l}</span></label>`).join('')}
      </div>
      <label class="field">Name<input name="name" required maxlength="50" value="${escapeHtml(v.name || '')}" placeholder="e.g. Rent"></label>
      <div class="form-grid tight two">
        <label class="field">Amount<input name="amount" type="number" inputmode="decimal" min="0" step="0.01" value="${Number(v.amount) ? v.amount : ''}" placeholder="0.00"></label>
        <label class="field">How often
          <select name="frequency">${Object.entries(FREQUENCIES).map(([id, l]) => `<option value="${id}" ${v.frequency === id ? 'selected' : ''}>${l}</option>`).join('')}</select>
        </label>
        <label class="field" data-freq="monthly yearly">Day of month<input name="dueDay" type="number" inputmode="numeric" min="1" max="31" value="${v.dueDay ?? 1}"></label>
        <label class="field" data-freq="yearly">Month
          <select name="month">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${Number(v.month) === i + 1 ? 'selected' : ''}>${new Date(2026, i, 1).toLocaleDateString(undefined, { month: 'long' })}</option>`).join('')}</select>
        </label>
        <label class="field" data-freq="weekly">Day of week
          <select name="weekday">${WEEKDAYS.map((w, i) => `<option value="${i}" ${Number(v.weekday) === i ? 'selected' : ''}>${w}</option>`).join('')}</select>
        </label>
        <label class="field" data-freq="biweekly">One of the dates<input name="anchorDate" type="date" value="${escapeHtml(v.anchorDate || today())}"></label>
      </div>
      <label class="field"><span data-acct-label>Paid from</span>
        <select name="accountId">${options(accts, v.accountId || '', { empty: 'Choose when paying' })}</select>
      </label>
      <label class="field" data-kind="income">Income source
        <select name="source">${options(s.incomeSources, v.source || s.incomeSources[0]?.id)}</select>
      </label>
      ${s.debts.length ? `
      <label class="field" data-kind="bill">Pays down a debt
        <select name="debtId">${options(s.debts.filter((d) => !d.archived || d.id === v.debtId), v.debtId || '', { empty: 'No' })}</select>
      </label>
      <p class="muted small" data-kind="bill">For example, link Car Payment to your car loan so each payment lowers the loan balance.</p>` : ''}
      <label class="check"><input type="checkbox" name="autopay" ${v.autopay ? 'checked' : ''}> <span data-auto-label>Autopay: mark as paid automatically on the due date</span></label>
      <label class="check"><input type="checkbox" name="active" ${v.active !== false ? 'checked' : ''}> Active (untick to pause)</label>
      <label class="field">Note<input name="note" maxlength="200" value="${escapeHtml(v.note || '')}" placeholder="Optional"></label>`,
    onOpen(form, close) {
      const el = form.elements;
      const sync = () => {
        const kind = el.kind.value;
        const f = el.frequency.value;
        form.querySelectorAll('[data-freq]').forEach((n) => { n.hidden = !n.dataset.freq.split(' ').includes(f); });
        form.querySelectorAll('[data-kind]').forEach((n) => { n.hidden = n.dataset.kind !== kind; });
        form.querySelector('[data-acct-label]').textContent = kind === 'income' ? 'Paid into' : 'Paid from';
        form.querySelector('[data-auto-label]').textContent = kind === 'income' ? 'Mark as received automatically on the date' : 'Autopay: mark as paid automatically on the due date';
      };
      form.querySelectorAll('input[name="kind"]').forEach((r) => r.addEventListener('change', sync));
      el.frequency.addEventListener('change', sync);
      sync();
      form.querySelector('[data-delete]')?.addEventListener('click', () => {
        if (!confirm(`Delete "${item.name}"? Past payments stay in your transactions.`)) return;
        close();
        store.remove('recurring', item.id);
        toast('Deleted');
      });
    },
    onSubmit(form) {
      const el = form.elements;
      const name = el.name.value.trim();
      if (!name) return 'Enter a name.';
      const dueDay = Number(el.dueDay.value) || 1;
      if (dueDay < 1 || dueDay > 31) return 'Day of month should be 1–31.';
      const kind = el.kind.value;
      const autopay = el.autopay.checked;
      const data = {
        kind,
        name,
        amount: el.amount.value === '' ? 0 : Number(el.amount.value),
        frequency: el.frequency.value,
        dueDay,
        month: Number(el.month.value),
        weekday: Number(el.weekday.value),
        anchorDate: el.anchorDate.value || today(),
        accountId: el.accountId.value || null,
        source: kind === 'income' ? el.source.value : null,
        debtId: kind === 'bill' && el.debtId ? el.debtId.value || null : null,
        autopay,
        autopayFrom: autopay ? (item?.autopay ? item.autopayFrom : today()) : null,
        active: el.active.checked,
        note: el.note.value.trim(),
      };
      if (autopay && !data.accountId) return 'Choose an account for autopay.';
      if (autopay && !(data.amount > 0)) return 'Enter an amount for autopay.';
      const recId = item?.id || uid();
      if (item) store.patch('recurring', item.id, data);
      else store.add('recurring', { id: recId, ...data, createdAt: new Date().toISOString() });
      toast('Saved');
      onSaved?.(recId);
      if (data.active) askAboutBlanks(store, 'recurring', recId);
      return undefined;
    },
  });
}

export function payOccurrence(store, item, dateKey) {
  const s = store.state;
  const paid = s.transactions.find((t) => t.recurringId === item.id && coveredDates(t).includes(dateKey));
  // Rent: each payment adds to the month, so offer a new one for what's left until it's all paid.
  const left = isRunning(item) ? Math.round(((Number(item.amount) || 0) - paidSoFar(s, item, parseDate(dateKey))) * 100) / 100 : null;
  if (paid && !(left > 0)) return openTransactionDialog(store, { tx: paid, title: `${item.name} payment` });
  const income = item.kind === 'income';
  return openTransactionDialog(store, {
    title: income ? `Received ${item.name}` : `Pay ${item.name}`,
    preset: {
      type: income ? 'income' : 'expense',
      amount: (left > 0 ? left : Number(item.amount)) || '',
      accountId: item.accountId || undefined,
      category: income ? null : item.kind === 'subscription' ? 'subscriptions' : 'bills',
      source: income ? item.source : null,
      payee: item.name,
      debtId: item.debtId || null,
      recurringId: item.id,
      dueDate: dateKey,
      date: dateKey < today() ? today() : today(),
    },
  });
}

function bind(main, store) {
  const rerender = () => renderBills(main, store);
  main.onclick = (ev) => {
    const btn = ev.target.closest('[data-action]');
    if (!btn || !main.contains(btn)) return undefined;
    const s = store.state;
    switch (btn.dataset.action) {
      case 'month-prev': ui.month = shiftMonth(ui.month, -1); return rerender();
      case 'month-next': ui.month = shiftMonth(ui.month, 1); return rerender();
      case 'month-today': ui.month = monthKey(new Date()); return rerender();
      case 'view': ui.view = btn.dataset.view; return rerender();
      case 'add-recurring': return recurringDialog(store);
      case 'edit-recurring': return recurringDialog(store, s.recurring.find((r) => r.id === btn.dataset.id));
      case 'occ': return payOccurrence(store, s.recurring.find((r) => r.id === btn.dataset.id), btn.dataset.date);
      default: return undefined;
    }
  };
}

registerFixer('recurring', recurringDialog);
registerFixer('pay', payOccurrence);
