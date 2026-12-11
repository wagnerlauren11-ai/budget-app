import { formatDate, daysSince, money, escapeHtml } from '../utils.js';
import { periodRange, clockTime } from '../dates.js';
import { totals, fmtHours } from '../timecalc.js';

export function renderDashboard(main, store) {
  const s = store.state;
  const lastBackup = s.settings.lastBackupAt;
  const hasData = s.projects.length || s.timeEntries.length || s.accounts.length
    || s.transactions.length || s.bills.length || s.debts.length;
  const needsBackup = hasData && daysSince(lastBackup) > 7;

  const now = new Date();
  const week = totals(s.timeEntries, periodRange('week', now, s.settings.weekStart));
  const month = totals(s.timeEntries, periodRange('month', now, s.settings.weekStart));
  const timer = s.activeTimer;
  const timerProject = timer && s.projects.find((p) => p.id === timer.projectId);

  const today = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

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

    <div class="stat-grid">
      <a class="card stat" href="#/time">
        <span class="stat-label">Hours this week</span>
        <span class="stat-value">${fmtHours(week.hours)}</span>
        <span class="muted small">${money(week.earned)} earned</span>
      </a>
      <a class="card stat" href="#/time">
        <span class="stat-label">Earned this month</span>
        <span class="stat-value">${money(month.earned)}</span>
        <span class="muted small">${fmtHours(month.hours)} worked</span>
      </a>
      <a class="card stat" href="#/money"><span class="stat-label">Spent this month</span><span class="stat-value muted">—</span></a>
      <a class="card stat" href="#/bills"><span class="stat-label">Bills due soon</span><span class="stat-value muted">—</span></a>
      <a class="card stat" href="#/debt"><span class="stat-label">Total debt</span><span class="stat-value muted">—</span></a>
    </div>

    ${s.projects.length ? '' : `
      <section class="card empty">
        <p class="eyebrow">Getting started</p>
        <p>Go to <a href="#/time">Time</a> to add your projects and pay rates, then start the stopwatch.</p>
      </section>`}
  `;
}
