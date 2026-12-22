// Earnings: pay read from pictures, with averages, a high score and the monthly and weekly goals.
// Completely separate from accounts: nothing here counts as income or changes a balance.
import { uid, escapeHtml, money, toast } from '../utils.js';
import { openDialog } from '../dialog.js';
import { registerFixer } from '../attention.js';
import * as D from '../dates.js';
import { goalPlan, monthKey, monthLabel } from '../finance.js';
import { progress } from '../ui.js';
import { fmtHours, entryKey, parseEarnings } from '../earnings.js';
import { readLines } from '../ocrimport.js';

// View state that doesn't need saving.
const ui = { best: 'week', listOpen: false, reading: false };

// ---------- Monthly earnings goal ----------
const fmtRange = (w) => {
  const last = D.addDays(w.end, -1);
  const a = D.shortDate(w.start);
  return w.days === 1 ? a : `${a} – ${D.shortDate(last)}`;
};

function goalCard(s) {
  const mKey = monthKey(new Date());
  const plan = goalPlan(s, mKey);
  if (!plan.goal) {
    return `
      <section class="card">
        <h2>Monthly goal</h2>
        <p class="muted">Set how much you want to earn this month. The app turns it into a weekly goal and adjusts it each week.</p>
        <div class="btn-row"><button class="btn" type="button" data-action="set-goal">Set monthly goal</button></div>
      </section>`;
  }
  const w = plan.current;
  const weekLeft = w ? Math.max(0, w.goal - w.earned) : 0;
  const weekPct = w && w.goal ? w.earned / w.goal : w ? 1 : 0;
  const monthPct = plan.earned / plan.goal;
  return `
    <section class="card goal-card">
      <div class="card-head">
        <div>
          <h2>Weekly goal</h2>
          <p class="muted small">${w ? fmtRange(w) : monthLabel(mKey)}</p>
        </div>
        <button class="btn secondary" type="button" data-action="set-goal">Edit goal</button>
      </div>
      ${w ? `
        <div class="goal-figures">
          <span class="goal-big">${money(w.earned)}</span>
          <span class="muted">of ${money(w.goal)}</span>
        </div>
        ${progress(weekPct, weekPct >= 1 ? 'ok' : 'neutral', 'Weekly goal progress')}
        <p class="small goal-note">${weekPct >= 1 ? '<strong>&#10003; Weekly goal reached.</strong> Anything more lowers next week\'s goal.' : `<strong>${money(weekLeft)}</strong> to go this week`}</p>` : ''}
      <div class="goal-month">
        <div class="goal-month-row"><span>${monthLabel(mKey, { month: 'long' })} goal</span><strong>${money(plan.earned)} / ${money(plan.goal)}</strong></div>
        ${progress(monthPct, monthPct >= 1 ? 'ok' : 'neutral', 'Monthly goal progress')}
        <div class="goal-month-row muted small"><span>${money(plan.remaining)} left</span></div>
      </div>
      <details class="goal-weeks">
        <summary>Week by week</summary>
        <table class="table">
          <thead><tr><th scope="col">Week</th><th scope="col" class="num">Goal</th><th scope="col" class="num">Earned</th></tr></thead>
          <tbody>
            ${plan.weeks.map((x) => `
              <tr class="${x.status}">
                <td>${fmtRange(x)}<span class="muted small block">${x.days} day${x.days === 1 ? '' : 's'}${x.status === 'current' ? ' · this week' : x.status === 'future' ? ' · estimate' : ''}</span></td>
                <td class="num">${money(x.goal)}</td>
                <td class="num">${x.status === 'future' ? '—' : money(x.earned)}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </details>
    </section>`;
}

function goalDialog(store) {
  const s = store.state;
  const mKey = monthKey(new Date());
  const current = s.monthlyGoals[mKey] ?? goalPlan(s, mKey).goal;
  openDialog({
    title: 'Monthly earnings goal',
    body: `
      <label class="field">Goal for ${monthLabel(mKey)}
        <input name="goal" type="number" inputmode="decimal" min="0" step="0.01" value="${current || ''}" placeholder="0.00">
      </label>
      <p class="muted small">The goal carries over to next month until you change it.</p>`,
    onSubmit(form) {
      const goal = parseFloat(form.elements.goal.value);
      if (!(goal >= 0)) return 'Enter a goal (0 or more).';
      store.update((st) => { st.monthlyGoals[mKey] = goal; });
      toast('Goal saved');
      return undefined;
    },
  });
}

// ---------- Averages and high score ----------
// Everything added up by week or month.
function periods(s, which) {
  const map = new Map();
  for (const e of s.earnings) {
    const d = D.fromInputs(e.date);
    const start = which === 'week' ? D.startOfWeek(d, s.settings.weekStart) : new Date(d.getFullYear(), d.getMonth(), 1);
    const key = D.dayKey(start);
    const p = map.get(key) || { start, hours: 0, earned: 0 };
    p.hours += Number(e.hours) || 0;
    p.earned += Number(e.amount) || 0;
    map.set(key, p);
  }
  return [...map.values()];
}

function averagesCard(s) {
  const hours = s.earnings.reduce((a, e) => a + (Number(e.hours) || 0), 0);
  const earned = s.earnings.reduce((a, e) => a + (Number(e.amount) || 0), 0);
  const weeks = periods(s, 'week').length;
  return `
    <div class="stat-grid">
      <div class="card stat"><span class="stat-label">Average hourly pay</span><span class="stat-value">${money(hours ? earned / hours : 0)}</span></div>
      <div class="card stat"><span class="stat-label">Average hours a week</span><span class="stat-value">${fmtHours(weeks ? hours / weeks : 0)}</span><span class="muted small">${weeks} week${weeks === 1 ? '' : 's'} worked</span></div>
    </div>`;
}

function bestCard(s) {
  const list = periods(s, ui.best);
  const top = (field) => list.reduce((a, p) => (!a || p[field] > a[field] ? p : a), null);
  const when = (p) => (ui.best === 'week' ? `Week of ${D.shortDate(p.start)}` : p.start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }));
  const row = (label, p, value) => `
    <div class="split-total"><span>${label}<span class="muted small block">${p ? when(p) : 'Nothing yet'}</span></span><strong>${value}</strong></div>`;
  const hours = top('hours');
  const earned = top('earned');
  return `
    <section class="card">
      <div class="card-head">
        <h2>High score</h2>
        <div class="segmented" role="group" aria-label="High score by">
          ${[['week', 'Weekly'], ['month', 'Monthly']].map(([id, l]) => `<button type="button" class="seg${ui.best === id ? ' active' : ''}" aria-pressed="${ui.best === id}" data-action="best" data-best="${id}">${l}</button>`).join('')}
        </div>
      </div>
      ${row('Most hours worked', hours, fmtHours(hours?.hours || 0))}
      ${row('Most income made', earned, money(earned?.earned || 0))}
    </section>`;
}

// ---------- Page ----------
export function renderEarnings(main, store) {
  const s = store.state;
  const list = [...s.earnings].sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));
  main.innerHTML = `
    <header class="page-header page-header-row">
      <h1>Earnings</h1>
      <button class="btn" type="button" data-action="upload" ${ui.reading ? 'disabled' : ''}>${ui.reading ? 'Reading…' : 'Upload picture'}</button>
    </header>
    <input type="file" accept="image/*" multiple hidden data-pictures>
    ${goalCard(s)}
    ${averagesCard(s)}
    ${bestCard(s)}
    <section class="card">
      <details class="tx-drop"${ui.listOpen ? ' open' : ''}>
        <summary><h2>Entries (${list.length})</h2></summary>
        ${list.map((e) => `
          <button type="button" class="entry-row" data-action="edit-earning" data-id="${e.id}">
            <span class="entry-main"><span class="entry-title">${D.shortDate(e.date)}</span><span class="entry-sub muted">${fmtHours(e.hours)} · ${money(e.rate)}/hr</span></span>
            <span class="entry-nums"><span>${money(e.amount)}</span></span>
          </button>`).join('') || '<p class="muted">Nothing yet. Upload a picture of your earnings.</p>'}
      </details>
      <button type="button" class="btn-link small" data-action="add-earning">+ Add by hand</button>
    </section>`;

  const rerender = () => renderEarnings(main, store);
  const drop = main.querySelector('.tx-drop');
  drop.ontoggle = () => { ui.listOpen = drop.open; };
  const picker = main.querySelector('[data-pictures]');
  picker.onchange = () => readPictures(store, [...picker.files], () => { if (location.hash.startsWith('#/earnings')) renderEarnings(main, store); });
  main.onchange = null;
  main.oninput = null;
  main.onclick = (ev) => {
    const btn = ev.target.closest('[data-action]');
    if (!btn || !main.contains(btn)) return;
    const { action, id } = btn.dataset;
    if (action === 'upload') picker.click();
    if (action === 'set-goal') goalDialog(store);
    if (action === 'best') { ui.best = btn.dataset.best; rerender(); }
    if (action === 'add-earning') earningDialog(store);
    if (action === 'edit-earning') earningDialog(store, store.state.earnings.find((e) => e.id === id));
  };
}

// ---------- Reading pictures ----------
async function readPictures(store, files, redraw) {
  if (!files.length) return;
  ui.reading = true;
  redraw();
  const found = [];
  let failed = '';
  try {
    for (const f of files) found.push(...parseEarnings(await readLines(f)));
  } catch (err) {
    failed = err.message || 'That picture could not be read.';
  }
  ui.reading = false;
  redraw();
  if (failed) toast(failed);
  else if (!found.length) toast('No earnings found. Try a screenshot that shows the totals and pay rates.');
  else checkDialog(store, found);
}

const fields = (e, i) => {
  const mins = Math.round((Number(e.hours) || 0) * 60);
  return `
    <label class="field">Date<input type="date" name="date${i}" value="${e.date || ''}"></label>
    <div class="form-grid tight two">
      <label class="field">Hours<input type="number" inputmode="numeric" min="0" step="1" name="h${i}" value="${e.amount ? Math.floor(mins / 60) : ''}"></label>
      <label class="field">Minutes<input type="number" inputmode="numeric" min="0" max="59" step="1" name="m${i}" value="${e.amount ? mins % 60 : ''}"></label>
      <label class="field">Pay rate<input type="number" inputmode="decimal" min="0" step="0.01" name="rate${i}" value="${e.rate || ''}"></label>
      <label class="field">Total earned<input type="number" inputmode="decimal" min="0" step="0.01" name="amount${i}" value="${e.amount || ''}"></label>
    </div>`;
};

// One entry from the form, or an error message.
function read(el, i) {
  const date = el[`date${i}`].value;
  const hours = (Number(el[`h${i}`].value) || 0) + (Number(el[`m${i}`].value) || 0) / 60;
  const amount = Math.round((Number(el[`amount${i}`].value) || 0) * 100) / 100;
  const rate = Number(el[`rate${i}`].value) || (hours ? Math.round((amount / hours) * 100) / 100 : 0);
  if (!date) return 'Choose a date for each entry.';
  if (!(amount > 0)) return 'Enter a total above $0.00.';
  if (!(hours > 0)) return 'Enter the time worked.';
  return { date, hours, rate, amount };
}

const save = (store, entries) => store.update((st) => {
  for (const e of entries) st.earnings.push({ id: uid(), ...e, createdAt: new Date().toISOString() });
});

// Check what was read before anything is saved. Repeats start unticked, so amounts aren't counted twice.
function checkDialog(store, found) {
  const have = new Set(store.state.earnings.map(entryKey));
  const rows = found.map((e) => {
    const key = e.date ? entryKey(e) : null;
    const repeat = key ? have.has(key) : false;
    if (key) have.add(key);
    return { ...e, repeat };
  });
  openDialog({
    title: `Check ${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}`,
    submitLabel: 'Save',
    body: rows.map((e, i) => `
      <div class="earn-check">
        <label class="check"><input type="checkbox" name="use${i}" ${e.repeat ? '' : 'checked'}> ${e.repeat ? 'Already added (tick to add again)' : `Add entry ${i + 1}`}</label>
        ${fields(e, i)}
      </div>`).join(''),
    onSubmit(form) {
      const el = form.elements;
      const out = [];
      for (let i = 0; i < rows.length; i++) {
        if (!el[`use${i}`].checked) continue;
        const e = read(el, i);
        if (typeof e === 'string') return `Entry ${i + 1}: ${e}`;
        out.push(e);
      }
      if (out.length) save(store, out);
      toast(out.length ? `Added ${out.length}` : 'Nothing added');
      return undefined;
    },
  });
}

function earningDialog(store, entry) {
  openDialog({
    title: entry ? 'Edit entry' : 'Add earnings',
    extraButtons: entry ? '<button type="button" class="btn danger" data-delete>Delete</button>' : '',
    body: fields(entry || { date: D.dayKey(new Date()) }, 0),
    onOpen(form, close) {
      form.querySelector('[data-delete]')?.addEventListener('click', () => {
        if (!confirm('Delete this entry?')) return;
        close();
        store.remove('earnings', entry.id);
        toast('Entry deleted');
      });
    },
    onSubmit(form) {
      const e = read(form.elements, 0);
      if (typeof e === 'string') return e;
      if (entry) store.patch('earnings', entry.id, e);
      else save(store, [e]);
      toast('Saved');
      return undefined;
    },
  });
}

registerFixer('earning', earningDialog);
