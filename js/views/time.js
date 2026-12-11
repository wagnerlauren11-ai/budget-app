import { uid, escapeHtml, money, toast } from '../utils.js';
import { registerFixer, askAboutBlanks } from '../attention.js';
import { openDialog } from '../dialog.js';
import * as D from '../dates.js';
import {
  entryHours, entryEarnings, timerElapsedMs, totals, projectColor, nextColorSlot, fmtHours,
} from '../timecalc.js';
import { barChart, legend, tipRow } from '../charts.js';
import { goalPlan, monthKey, monthLabel, ACCOUNT_TYPES } from '../finance.js';
import { progress, options } from '../ui.js';

// View state that doesn't need saving.
const ui = { period: 'week', anchor: new Date(), project: 'all', metric: 'hours', from: null, to: null };

// Custom range: from/to are inclusive 'YYYY-MM-DD' dates (e.g. a pay period). Defaults to the last 14 days.
function reportRange(s) {
  if (ui.period !== 'custom') return D.periodRange(ui.period, ui.anchor, s.settings.weekStart);
  if (!ui.from || !ui.to) {
    const today = D.startOfDay(new Date());
    ui.to = D.dayKey(today);
    ui.from = D.dayKey(D.addDays(today, -13));
  }
  let start = D.fromInputs(ui.from);
  let end = D.addDays(D.fromInputs(ui.to), 1);
  if (end <= start) { [start, end] = [D.addDays(end, -1), D.addDays(start, 1)]; }
  return { start, end };
}
const rangeDays = (r) => Math.round((r.end - r.start) / 86400000);
const byMonth = (r) => (ui.period === 'year' || (ui.period === 'custom' && rangeDays(r) > 62));
let ticker = null;

export function renderTime(main, store) {
  clearInterval(ticker);
  const s = store.state;
  const byId = Object.fromEntries(s.projects.map((p) => [p.id, p]));
  if (ui.project !== 'all' && !byId[ui.project]) ui.project = 'all';

  const range = reportRange(s);
  const filtered = s.timeEntries.filter((e) => ui.project === 'all' || e.projectId === ui.project);
  const inPeriod = filtered.filter((e) => D.inRange(new Date(e.start), range));

  main.innerHTML = `
    <header class="page-header page-header-row">
      <h1>Time</h1>
      ${s.projects.length ? '<button class="btn secondary" type="button" data-action="add-entry">Add time</button>' : ''}
    </header>
    ${timerCard(s, byId)}
    ${s.projects.length ? goalCard(s) : ''}
    ${s.timeEntries.length ? summaryTiles(s) : ''}
    ${s.timeEntries.length ? report(s, byId, range, inPeriod) : ''}
    ${projectsCard(s)}
  `;

  bind(main, store, byId);
  startTicker(main, s, byId);
}

// ---------- Stopwatch ----------
function timerCard(s, byId) {
  const t = s.activeTimer;
  const active = s.projects.filter((p) => !p.archived);

  if (!t && !active.length) {
    return `
      <section class="card">
        <h2>Stopwatch</h2>
        <p class="muted">Add a project and its hourly pay rate to start tracking time.</p>
        <div class="btn-row"><button class="btn" type="button" data-action="add-project">Add your first project</button></div>
      </section>`;
  }

  if (!t) {
    const last = active.some((p) => p.id === s.settings.lastProjectId) ? s.settings.lastProjectId : active[0].id;
    return `
      <section class="card">
        <h2>Stopwatch</h2>
        <div class="timer-start">
          <label class="field">Project
            <select id="timer-project">
              ${active.map((p) => `<option value="${p.id}" ${p.id === last ? 'selected' : ''}>${escapeHtml(p.name)} · ${money(p.rate)}/h</option>`).join('')}
            </select>
          </label>
          <button class="btn btn-lg" type="button" data-action="timer-start">Start</button>
        </div>
      </section>`;
  }

  const p = byId[t.projectId];
  return `
    <section class="card timer ${t.pausedAt ? 'paused' : 'running'}">
      <div class="timer-head">
        <span class="dot" style="background:${projectColor(p)}"></span>
        <strong>${escapeHtml(p?.name || 'Unknown project')}</strong>
        <span class="badge">${t.pausedAt ? 'Paused' : 'Running'}</span>
      </div>
      <div class="timer-clock" id="timer-clock" aria-live="off">00:00:00</div>
      <p class="muted" id="timer-earned"></p>
      <div class="btn-row">
        ${t.pausedAt
          ? '<button class="btn" type="button" data-action="timer-resume">Resume</button>'
          : '<button class="btn secondary" type="button" data-action="timer-pause">Pause</button>'}
        <button class="btn" type="button" data-action="timer-stop">Stop &amp; save</button>
        <button class="btn danger" type="button" data-action="timer-discard">Discard</button>
      </div>
      <p class="muted small">Started ${D.clockTime(t.start)}${t.pausedMs ? ` · ${Math.round(t.pausedMs / 60000)} min paused` : ''}. Keeps running if you close the app.</p>
    </section>`;
}

function startTicker(main, s, byId) {
  const t = s.activeTimer;
  if (!t) return;
  const clock = main.querySelector('#timer-clock');
  const earned = main.querySelector('#timer-earned');
  const rate = byId[t.projectId]?.rate || 0;
  const tick = () => {
    if (!clock.isConnected) return clearInterval(ticker);
    const ms = timerElapsedMs(t);
    clock.textContent = D.hms(ms);
    earned.textContent = `${money((ms / 3.6e6) * rate)} earned so far`;
  };
  tick();
  if (!t.pausedAt) ticker = setInterval(tick, 1000);
}

// ---------- Monthly earnings goal ----------
const fmtRange = (w) => {
  const last = D.addDays(w.end, -1);
  const a = w.start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return w.days === 1 ? a : `${a} – ${last.toLocaleDateString(undefined, { day: 'numeric' })}`;
};

function goalCard(s) {
  const mKey = monthKey(new Date());
  const plan = goalPlan(s, mKey);
  const hasGoalProjects = s.projects.some((p) => !p.archived && p.countsTowardGoal !== false);
  if (!hasGoalProjects) {
    return `
      <section class="card">
        <h2>Monthly goal</h2>
        <p class="muted">Mark a project as counting toward your goal (edit it under Projects) to use a monthly earnings goal.</p>
      </section>`;
  }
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
  const monthPct = plan.goal ? plan.earned / plan.goal : 0;
  const lastWeekDay = w ? D.addDays(w.end, -1).toLocaleDateString(undefined, { weekday: 'long' }) : '';
  return `
    <section class="card goal-card">
      <div class="card-head">
        <div>
          <h2>Weekly goal</h2>
          <p class="muted small">${w ? `${fmtRange(w)} · ends ${lastWeekDay}` : monthLabel(mKey)}</p>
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
        <div class="goal-month-row muted small"><span>${money(plan.remaining)} left</span>${plan.extra ? `<span>+ ${money(plan.extra)} extra money</span>` : ''}</div>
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
        <p class="muted small">Each week's goal is what's left of the month, split by the days remaining. When a week ends, the next goal is recalculated from what you actually earned.</p>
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
      <p class="muted small">Counts earnings from projects marked "counts toward goal". Extra money (like babysitting) is shown separately. The goal carries over to next month until you change it.</p>`,
    onSubmit(form) {
      const goal = parseFloat(form.elements.goal.value);
      if (!(goal >= 0)) return 'Enter a goal (0 or more).';
      store.update((st) => { st.monthlyGoals[mKey] = goal; });
      toast('Goal saved');
      return undefined;
    },
  });
}

// ---------- Summary ----------
function summaryTiles(s) {
  const now = new Date();
  const ws = s.settings.weekStart;
  const tiles = [
    ['Today', D.periodRange('day', now, ws)],
    ['This week', D.periodRange('week', now, ws)],
    ['This month', D.periodRange('month', now, ws)],
    ['This year', D.periodRange('year', now, ws)],
  ];
  return `
    <div class="stat-grid four">
      ${tiles.map(([label, r]) => {
        const t = totals(s.timeEntries, r);
        return `
          <div class="card stat">
            <span class="stat-label">${label}</span>
            <span class="stat-value">${fmtHours(t.hours)}</span>
            <span class="muted small">${money(t.earned)}</span>
          </div>`;
      }).join('')}
    </div>`;
}

// ---------- Reports ----------
function seriesFor(project) {
  return project?.colorSlot
    ? { key: project.id, name: project.name, color: projectColor(project) }
    : { key: 'other', name: 'Other projects', color: 'var(--series-other)' };
}

function report(s, byId, range, inPeriod) {
  const isCurrent = D.inRange(new Date(), range);
  const fmt = ui.metric === 'hours' ? fmtHours : (v) => money(v);
  const tickFmt = ui.metric === 'hours' ? (v) => `${+v.toFixed(2)}` : (v) => money(v).replace(/\.00$/, '');
  const value = (e) => (ui.metric === 'hours' ? entryHours(e) : entryEarnings(e));
  const periodTotals = inPeriod.reduce((acc, e) => ({ h: acc.h + entryHours(e), m: acc.m + entryEarnings(e) }), { h: 0, m: 0 });

  // Series in fixed project order, only those with time in this period.
  const order = s.projects.map(seriesFor);
  const seriesKeys = new Set(inPeriod.map((e) => seriesFor(byId[e.projectId]).key));
  const series = order.filter((x, i) => seriesKeys.has(x.key) && order.findIndex((y) => y.key === x.key) === i);

  // Buckets: days for week/month, months for year.
  const buckets = [];
  if (byMonth(range)) {
    for (let start = new Date(range.start.getFullYear(), range.start.getMonth(), 1); start < range.end; start = new Date(start.getFullYear(), start.getMonth() + 1, 1)) {
      buckets.push({
        start: start < range.start ? range.start : start,
        end: new Date(Math.min(new Date(start.getFullYear(), start.getMonth() + 1, 1), range.end)),
        label: start.toLocaleDateString(undefined, { month: 'short' }),
        title: start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
      });
    }
  } else {
    const shortSpan = ui.period === 'week' || (ui.period === 'custom' && rangeDays(range) <= 8);
    const step = Math.ceil(rangeDays(range) / 7);
    let i = 0;
    for (let d = range.start; d < range.end; d = D.addDays(d, 1), i++) {
      buckets.push({
        start: d, end: D.addDays(d, 1),
        label: shortSpan ? d.toLocaleDateString(undefined, { weekday: 'short' }) : String(d.getDate()),
        showLabel: shortSpan || (ui.period === 'custom' ? i % step === 0 : d.getDate() === 1 || d.getDate() % 5 === 0),
        title: d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }),
      });
    }
  }
  for (const b of buckets) {
    const es = inPeriod.filter((e) => D.inRange(new Date(e.start), b));
    b.segments = series.map((x) => ({
      ...x,
      value: es.filter((e) => seriesFor(byId[e.projectId]).key === x.key).reduce((a, e) => a + value(e), 0),
    }));
    b.total = b.segments.reduce((a, x) => a + x.value, 0);
    const other = ui.metric === 'hours'
      ? money(es.reduce((a, e) => a + entryEarnings(e), 0))
      : fmtHours(es.reduce((a, e) => a + entryHours(e), 0));
    b.tip = `<div class="tip-title">${escapeHtml(b.title)}</div>
      ${b.segments.filter((x) => x.value > 0).map((x) => tipRow(x.color, x.name, fmt(x.value))).join('')}
      <div class="tip-total"><span>Total</span><strong>${escapeHtml(fmt(b.total))}</strong></div>
      ${b.total > 0 ? `<div class="tip-sub">${escapeHtml(other)}</div>` : ''}`;
  }

  const projectOptions = s.projects.map((p) => `<option value="${p.id}" ${ui.project === p.id ? 'selected' : ''}>${escapeHtml(p.name)}${p.archived ? ' (archived)' : ''}</option>`).join('');

  return `
    <div class="filters">
      <div class="segmented" role="group" aria-label="Period">
        ${['week', 'month', 'year', 'custom'].map((p) => `<button type="button" class="seg${ui.period === p ? ' active' : ''}" aria-pressed="${ui.period === p}" data-action="period" data-period="${p}">${p[0].toUpperCase() + p.slice(1)}</button>`).join('')}
      </div>
      ${ui.period === 'custom' ? `
      <div class="range-inputs">
        <label class="field">From<input type="date" id="range-from" value="${ui.from}"></label>
        <label class="field">To<input type="date" id="range-to" value="${ui.to}"></label>
      </div>` : ''}
      <div class="period-nav">
        <button type="button" class="icon-btn" data-action="prev" aria-label="Previous ${ui.period === 'custom' ? 'range' : ui.period}">&#8249;</button>
        <span class="period-label">${D.periodLabel(ui.period, range)}${ui.period === 'custom' ? ` <span class="muted small">(${rangeDays(range)} days)</span>` : ''}</span>
        <button type="button" class="icon-btn" data-action="next" aria-label="Next ${ui.period === 'custom' ? 'range' : ui.period}">&#8250;</button>
        ${isCurrent || ui.period === 'custom' ? '' : '<button type="button" class="btn-link" data-action="today">Today</button>'}
      </div>
      <select id="filter-project" aria-label="Project filter">
        <option value="all">All projects</option>${projectOptions}
      </select>
    </div>

    <section class="card">
      <div class="card-head">
        <div>
          <h2>${ui.metric === 'hours' ? 'Hours' : 'Earnings'} by ${byMonth(range) ? 'month' : 'day'}</h2>
          <p class="muted small">${fmtHours(periodTotals.h)} · ${money(periodTotals.m)} in ${D.periodLabel(ui.period, range)}</p>
        </div>
        <div class="segmented small" role="group" aria-label="Measure">
          <button type="button" class="seg${ui.metric === 'hours' ? ' active' : ''}" aria-pressed="${ui.metric === 'hours'}" data-action="metric" data-metric="hours">Hours</button>
          <button type="button" class="seg${ui.metric === 'money' ? ' active' : ''}" aria-pressed="${ui.metric === 'money'}" data-action="metric" data-metric="money">Earnings</button>
        </div>
      </div>
      ${legend(series)}
      ${barChart({ buckets, format: fmt, tickFormat: tickFmt, label: `${ui.metric === 'hours' ? 'Hours' : 'Earnings'} by ${byMonth(range) ? 'month' : 'day'}` })}
    </section>

    ${ui.period === 'week' ? '' : weekdayCard(s, range, inPeriod)}
    ${projectBreakdown(byId, inPeriod, periodTotals)}
    ${entriesCard(byId, inPeriod, range)}
  `;
}

function weekdayCard(s, range, inPeriod) {
  const ws = s.settings.weekStart;
  const today = D.startOfDay(new Date());
  const countEnd = D.addDays(today, 1) < range.end ? D.addDays(today, 1) : range.end;
  const buckets = [];
  for (let i = 0; i < 7; i++) {
    const dow = (ws + i) % 7;
    const sample = D.addDays(D.startOfWeek(new Date(2026, 0, 7), 0), dow); // any week works for names
    const es = inPeriod.filter((e) => new Date(e.start).getDay() === dow);
    const hours = es.reduce((a, e) => a + entryHours(e), 0);
    let count = 0;
    for (let d = range.start; d < countEnd; d = D.addDays(d, 1)) if (d.getDay() === dow) count++;
    const plural = sample.toLocaleDateString(undefined, { weekday: 'long' });
    buckets.push({
      label: sample.toLocaleDateString(undefined, { weekday: 'short' }),
      title: plural,
      total: hours,
      segments: [{ value: hours, color: 'var(--accent)' }],
      tip: `<div class="tip-title">${escapeHtml(plural)}s</div>
        <div class="tip-total"><span>Total</span><strong>${escapeHtml(fmtHours(hours))}</strong></div>
        <div class="tip-sub">${count ? `${escapeHtml(fmtHours(hours / count))} average over ${count} ${escapeHtml(plural)}${count === 1 ? '' : 's'}` : 'None yet'}</div>`,
    });
  }
  return `
    <section class="card">
      <h2>Hours by day of week</h2>
      <p class="muted small">Total for each weekday in ${D.periodLabel(ui.period, range)}. Tap a bar for the average.</p>
      ${barChart({ buckets, format: fmtHours, tickFormat: (v) => `${+v.toFixed(2)}`, label: 'Hours by day of week' })}
    </section>`;
}

function projectBreakdown(byId, inPeriod, t) {
  if (!inPeriod.length) return '';
  const rows = new Map();
  for (const e of inPeriod) {
    const r = rows.get(e.projectId) || { p: byId[e.projectId], h: 0, m: 0 };
    r.h += entryHours(e);
    r.m += entryEarnings(e);
    rows.set(e.projectId, r);
  }
  const sorted = [...rows.values()].sort((a, b) => b.h - a.h);
  return `
    <section class="card">
      <h2>By project</h2>
      <table class="table">
        <thead><tr><th scope="col">Project</th><th scope="col" class="num">Hours</th><th scope="col" class="num">Earned</th></tr></thead>
        <tbody>
          ${sorted.map((r) => `
            <tr>
              <td>
                <span class="cell-name"><span class="dot" style="background:${projectColor(r.p)}"></span>${escapeHtml(r.p?.name || 'Deleted project')}</span>
                <span class="share" aria-hidden="true"><span style="width:${t.h ? (r.h / t.h) * 100 : 0}%;background:${projectColor(r.p)}"></span></span>
              </td>
              <td class="num">${fmtHours(r.h)}<span class="muted small block">${t.h ? Math.round((r.h / t.h) * 100) : 0}%</span></td>
              <td class="num">${money(r.m)}</td>
            </tr>`).join('')}
        </tbody>
        <tfoot><tr><th scope="row">Total</th><td class="num">${fmtHours(t.h)}</td><td class="num">${money(t.m)}</td></tr></tfoot>
      </table>
    </section>`;
}

function entriesCard(byId, inPeriod, range) {
  const sorted = [...inPeriod].sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
  const days = new Map();
  for (const e of sorted) {
    const k = D.dayKey(new Date(e.start));
    if (!days.has(k)) days.set(k, []);
    days.get(k).push(e);
  }
  return `
    <section class="card">
      <div class="card-head">
        <h2>Entries</h2>
        <span class="muted small">${sorted.length} in ${D.periodLabel(ui.period, range)}</span>
      </div>
      ${sorted.length ? [...days.values()].map((es) => {
        const day = new Date(es[0].start);
        const h = es.reduce((a, e) => a + entryHours(e), 0);
        const m = es.reduce((a, e) => a + entryEarnings(e), 0);
        return `
          <div class="day-group">
            <div class="day-head">
              <span>${day.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
              <span class="muted">${fmtHours(h)} · ${money(m)}</span>
            </div>
            ${es.map((e) => entryRow(e, byId[e.projectId])).join('')}
          </div>`;
      }).join('') : '<p class="muted">No entries in this period.</p>'}
    </section>`;
}

function entryRow(e, p) {
  const parts = [
    e.hoursOnly ? 'Hours entered' : `${D.clockTime(e.start)} – ${D.clockTime(e.end)}`,
    e.breakMs ? `${Math.round(e.breakMs / 60000)} min break` : '',
    e.note || '',
  ].filter(Boolean);
  return `
    <button type="button" class="entry-row" data-action="edit-entry" data-id="${e.id}" aria-label="Edit entry">
      <span class="dot" style="background:${projectColor(p)}"></span>
      <span class="entry-main">
        <span class="entry-title">${escapeHtml(p?.name || 'Deleted project')}</span>
        <span class="entry-sub muted">${escapeHtml(parts.join(' · '))}</span>
      </span>
      <span class="entry-nums">
        <span>${fmtHours(entryHours(e))}</span>
        <span class="muted small">${money(entryEarnings(e))}</span>
      </span>
    </button>`;
}

// ---------- Projects ----------
function projectsCard(s) {
  if (!s.projects.length) return '';
  const hoursBy = {};
  for (const e of s.timeEntries) hoursBy[e.projectId] = (hoursBy[e.projectId] || 0) + entryHours(e);
  const row = (p) => `
    <button type="button" class="entry-row" data-action="edit-project" data-id="${p.id}" aria-label="Edit ${escapeHtml(p.name)}">
      <span class="dot" style="background:${projectColor(p)}"></span>
      <span class="entry-main">
        <span class="entry-title">${escapeHtml(p.name)}</span>
        <span class="entry-sub muted">${fmtHours(hoursBy[p.id] || 0)} all time</span>
      </span>
      <span class="entry-nums"><span>${money(p.rate)}/h</span></span>
    </button>`;
  const active = s.projects.filter((p) => !p.archived);
  const archived = s.projects.filter((p) => p.archived);
  return `
    <section class="card">
      <div class="card-head">
        <h2>Projects</h2>
        <button class="btn secondary" type="button" data-action="add-project">Add project</button>
      </div>
      ${active.map(row).join('') || '<p class="muted">No active projects.</p>'}
      ${archived.length ? `<details class="archived"><summary>Archived (${archived.length})</summary>${archived.map(row).join('')}</details>` : ''}
    </section>`;
}

function projectDialog(store, p) {
  const s = store.state;
  const hasEntries = p && s.timeEntries.some((e) => e.projectId === p.id);
  let extra = '';
  if (p && hasEntries) extra = `<button type="button" class="btn danger" data-archive>${p.archived ? 'Restore' : 'Archive'}</button>`;
  else if (p) extra = '<button type="button" class="btn danger" data-delete>Delete</button>';

  openDialog({
    title: p ? 'Edit project' : 'New project',
    submitLabel: p ? 'Save' : 'Add project',
    extraButtons: extra,
    body: `
      <label class="field">Project name
        <input name="name" required maxlength="60" autocomplete="off" value="${escapeHtml(p?.name || '')}">
      </label>
      <label class="field">Pay rate per hour
        <input name="rate" type="number" inputmode="decimal" min="0" step="0.01" required value="${p && Number(p.rate) ? p.rate : ''}" placeholder="0.00">
      </label>
      <label class="check"><input type="checkbox" name="countsTowardGoal" ${p?.countsTowardGoal === false ? '' : 'checked'}> Counts toward my monthly goal</label>
      <p class="muted small">Untick for extra money, like babysitting.</p>
      <label class="field">Earnings are paid into
        <select name="payAccountId">${options(s.accounts.filter((a) => !a.archived && a.type !== 'credit').map((a) => ({ id: a.id, name: `${a.name} (${ACCOUNT_TYPES[a.type]})` })), p?.payAccountId || '', { empty: 'Not tracked in an account' })}</select>
      </label>
      <p class="muted small">Choose your work account to have new earnings added to its balance automatically.</p>
      ${hasEntries ? `<label class="check"><input type="checkbox" name="applyPast"> Also change the rate on past entries for this project</label>
      <p class="muted small">Leave unchecked to keep past earnings at the rate they were recorded with.</p>` : ''}
      ${p && hasEntries ? '<p class="muted small">Projects with time recorded can be archived (hidden from the stopwatch) instead of deleted.</p>' : ''}`,
    onOpen(form, close) {
      form.querySelector('[data-delete]')?.addEventListener('click', () => {
        if (s.activeTimer?.projectId === p.id) return toast('Stop the stopwatch for this project first.');
        if (!confirm(`Delete the project "${p.name}"?`)) return;
        close();
        store.remove('projects', p.id);
        toast('Project deleted');
      });
      form.querySelector('[data-archive]')?.addEventListener('click', () => {
        if (!p.archived && s.activeTimer?.projectId === p.id) return toast('Stop the stopwatch for this project first.');
        close();
        store.update((st) => {
          const proj = st.projects.find((x) => x.id === p.id);
          if (proj.archived) {
            proj.archived = false;
            const clash = st.projects.some((x) => x.id !== proj.id && !x.archived && x.colorSlot === proj.colorSlot);
            if (clash || !proj.colorSlot) proj.colorSlot = nextColorSlot(st.projects, proj.id);
          } else {
            proj.archived = true;
          }
        });
        toast(p.archived ? 'Project restored' : 'Project archived');
      });
    },
    onSubmit(form) {
      const name = form.elements.name.value.trim();
      const rate = parseFloat(form.elements.rate.value);
      if (!name) return 'Enter a project name.';
      if (!(rate >= 0)) return 'Enter a pay rate (0 or more).';
      const dupe = s.projects.some((x) => x.id !== p?.id && x.name.toLowerCase() === name.toLowerCase());
      if (dupe) return 'You already have a project with that name.';
      const applyPast = form.elements.applyPast?.checked;
      const countsTowardGoal = form.elements.countsTowardGoal.checked;
      const payAccountId = form.elements.payAccountId.value || null;
      const payFrom = payAccountId && payAccountId !== p?.payAccountId ? new Date().toISOString() : (p?.payFrom || null);
      const projId = p?.id || uid();
      if (p) {
        store.update((st) => {
          Object.assign(st.projects.find((x) => x.id === p.id), { name, rate, countsTowardGoal, payAccountId, payFrom });
          if (applyPast) st.timeEntries.forEach((e) => { if (e.projectId === p.id) e.rate = rate; });
        });
        toast('Project saved');
      } else {
        store.add('projects', {
          id: projId, name, rate, colorSlot: nextColorSlot(s.projects), countsTowardGoal, payAccountId, payFrom, archived: false, createdAt: new Date().toISOString(),
        });
        toast('Project added');
      }
      askAboutBlanks(store, 'project', projId);
      return undefined;
    },
  });
}

// ---------- Time entries ----------
function entryDialog(store, e) {
  const s = store.state;
  const options = s.projects.filter((p) => !p.archived || p.id === e?.projectId);
  const defaultProject = e?.projectId || (options.some((p) => p.id === s.settings.lastProjectId) ? s.settings.lastProjectId : options[0]?.id);
  const start = e ? new Date(e.start) : null;
  const mode = e?.hoursOnly ? 'hours' : 'range';
  const rateOf = (id) => s.projects.find((p) => p.id === id)?.rate ?? 0;

  openDialog({
    title: e ? 'Edit time' : 'Add time',
    submitLabel: e ? 'Save' : 'Add time',
    extraButtons: e ? '<button type="button" class="btn danger" data-delete>Delete</button>' : '',
    body: `
      <label class="field">Project
        <select name="projectId">
          ${options.map((p) => `<option value="${p.id}" ${p.id === defaultProject ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
        </select>
      </label>
      <fieldset class="radio-row">
        <legend class="visually-hidden">How to enter the time</legend>
        <label class="radio"><input type="radio" name="mode" value="range" ${mode === 'range' ? 'checked' : ''}> Start &amp; end</label>
        <label class="radio"><input type="radio" name="mode" value="hours" ${mode === 'hours' ? 'checked' : ''}> Total hours</label>
      </fieldset>
      <label class="field">Date
        <input type="date" name="date" required value="${D.dayKey(start || new Date())}">
      </label>
      <div class="form-grid tight" data-mode="range" ${mode === 'range' ? '' : 'hidden'}>
        <label class="field">Start<input type="time" name="startTime" value="${e && !e.hoursOnly ? D.timeInput(start) : ''}"></label>
        <label class="field">End<input type="time" name="endTime" value="${e && !e.hoursOnly ? D.timeInput(new Date(e.end)) : ''}"></label>
        <label class="field">Break (min)<input type="number" name="breakMin" inputmode="numeric" min="0" step="1" value="${e?.breakMs ? Math.round(e.breakMs / 60000) : ''}" placeholder="0"></label>
      </div>
      <div data-mode="hours" ${mode === 'hours' ? '' : 'hidden'}>
        <label class="field">Hours worked<input type="number" name="hours" inputmode="decimal" min="0" max="24" step="0.01" value="${e?.hoursOnly ? +entryHours(e).toFixed(2) : ''}" placeholder="e.g. 7.5"></label>
      </div>
      <label class="field">Pay rate per hour
        <input type="number" name="rate" inputmode="decimal" min="0" step="0.01" value="${(e ? e.rate : rateOf(defaultProject)) || ''}" placeholder="0.00">
      </label>
      <label class="field">Note<input name="note" maxlength="200" placeholder="Optional" value="${escapeHtml(e?.note || '')}"></label>`,
    onOpen(form, close) {
      let rateTouched = !!e;
      form.elements.rate.addEventListener('input', () => { rateTouched = true; });
      form.elements.projectId.addEventListener('change', () => {
        if (!rateTouched) form.elements.rate.value = rateOf(form.elements.projectId.value);
      });
      form.querySelectorAll('input[name="mode"]').forEach((r) => r.addEventListener('change', () => {
        form.querySelectorAll('[data-mode]').forEach((el) => { el.hidden = el.dataset.mode !== form.elements.mode.value; });
      }));
      form.querySelector('[data-delete]')?.addEventListener('click', () => {
        if (!confirm('Delete this time entry?')) return;
        close();
        store.remove('timeEntries', e.id);
        toast('Entry deleted');
      });
    },
    onSubmit(form) {
      const projectId = form.elements.projectId.value;
      const rate = parseFloat(form.elements.rate.value);
      const date = form.elements.date.value;
      if (!projectId) return 'Choose a project.';
      if (!date) return 'Choose a date.';
      if (!(rate >= 0)) return 'Enter a pay rate (0 or more).';
      let startD;
      let endD;
      let breakMs = 0;
      const hoursOnly = form.elements.mode.value === 'hours';
      if (hoursOnly) {
        const hours = parseFloat(form.elements.hours.value);
        if (!(hours > 0 && hours <= 24)) return 'Enter hours between 0 and 24.';
        startD = D.fromInputs(date);
        endD = new Date(startD.getTime() + Math.round(hours * 3.6e6));
      } else {
        if (!form.elements.startTime.value || !form.elements.endTime.value) return 'Enter a start and end time.';
        startD = D.fromInputs(date, form.elements.startTime.value);
        endD = D.fromInputs(date, form.elements.endTime.value);
        if (endD <= startD) endD = D.addDays(endD, 1); // worked past midnight
        breakMs = Math.max(0, parseFloat(form.elements.breakMin.value) || 0) * 60000;
        if (breakMs >= endD - startD) return 'The break is as long as the whole shift.';
      }
      const data = {
        projectId, rate, start: startD.toISOString(), end: endD.toISOString(), breakMs, hoursOnly, note: form.elements.note.value.trim(),
      };
      if (e) {
        store.patch('timeEntries', e.id, data);
        toast('Entry saved');
      } else {
        store.update((st) => {
          st.timeEntries.push({ id: uid(), ...data });
          st.settings.lastProjectId = projectId;
        });
        toast(`Added ${fmtHours(entryHours(data))} · ${money(entryEarnings(data))}`);
      }
      // Jump the report to the entry's period so it's visible.
      ui.anchor = startD;
      return undefined;
    },
  });
}

// ---------- Events ----------
function bind(main, store, byId) {
  const rerender = () => renderTime(main, store);

  main.onclick = (ev) => {
    const btn = ev.target.closest('[data-action]');
    if (!btn || !main.contains(btn)) return;
    const s = store.state;
    const now = new Date().toISOString();

    switch (btn.dataset.action) {
      case 'add-project': return projectDialog(store);
      case 'set-goal': return goalDialog(store);
      case 'edit-project': return projectDialog(store, byId[btn.dataset.id]);
      case 'add-entry': return entryDialog(store);
      case 'edit-entry': return entryDialog(store, s.timeEntries.find((e) => e.id === btn.dataset.id));

      case 'timer-start': {
        const projectId = main.querySelector('#timer-project').value;
        return store.update((st) => {
          st.activeTimer = { projectId, start: now, pausedMs: 0, pausedAt: null };
          st.settings.lastProjectId = projectId;
        });
      }
      case 'timer-pause':
        return store.update((st) => { st.activeTimer.pausedAt = now; });
      case 'timer-resume':
        return store.update((st) => {
          const t = st.activeTimer;
          t.pausedMs += Date.now() - Date.parse(t.pausedAt);
          t.pausedAt = null;
        });
      case 'timer-stop': {
        const t = s.activeTimer;
        const entry = {
          id: uid(),
          projectId: t.projectId,
          start: t.start,
          end: t.pausedAt || now,
          breakMs: t.pausedMs || 0,
          rate: byId[t.projectId]?.rate || 0,
          hoursOnly: false,
          note: '',
        };
        store.update((st) => {
          st.timeEntries.push(entry);
          st.activeTimer = null;
        });
        ui.anchor = new Date(entry.start);
        return toast(`Saved ${fmtHours(entryHours(entry))} · ${money(entryEarnings(entry))}`);
      }
      case 'timer-discard':
        if (!confirm('Discard this stopwatch time without saving it?')) return undefined;
        return store.update((st) => { st.activeTimer = null; });

      case 'period':
        ui.period = btn.dataset.period;
        return rerender();
      case 'metric':
        ui.metric = btn.dataset.metric;
        return rerender();
      case 'prev':
      case 'next':
        if (ui.period === 'custom') {
          // Move the whole range back or forward by its own length (handy for pay periods).
          const r = reportRange(store.state);
          const n = rangeDays(r) * (btn.dataset.action === 'next' ? 1 : -1);
          ui.from = D.dayKey(D.addDays(r.start, n));
          ui.to = D.dayKey(D.addDays(r.end, n - 1));
          return rerender();
        }
        ui.anchor = D.shiftAnchor(ui.period, ui.anchor, btn.dataset.action === 'next' ? 1 : -1);
        return rerender();
      case 'today':
        ui.anchor = new Date();
        return rerender();
      default:
        return undefined;
    }
  };

  main.onchange = (ev) => {
    if (ev.target.id === 'range-from' || ev.target.id === 'range-to') {
      if (!ev.target.value) return;
      ui[ev.target.id === 'range-from' ? 'from' : 'to'] = ev.target.value;
      if (ui.from > ui.to) [ui.from, ui.to] = [ui.to, ui.from];
      rerender();
      return;
    }
    if (ev.target.id === 'filter-project') {
      ui.project = ev.target.value;
      rerender();
    }
  };
}

registerFixer('project', projectDialog);
