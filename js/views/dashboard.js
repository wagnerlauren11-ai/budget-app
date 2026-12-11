import { formatDate, daysSince } from '../utils.js';

export function renderDashboard(main, store) {
  const s = store.state;
  const lastBackup = s.settings.lastBackupAt;
  const backupAge = daysSince(lastBackup);
  const hasData = s.projects.length || s.timeEntries.length || s.accounts.length
    || s.transactions.length || s.bills.length || s.debts.length;
  const needsBackup = hasData && backupAge > 7;

  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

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

    <div class="stat-grid">
      <a class="card stat" href="#/time"><span class="stat-label">Hours this week</span><span class="stat-value muted">—</span></a>
      <a class="card stat" href="#/time"><span class="stat-label">Earned this month</span><span class="stat-value muted">—</span></a>
      <a class="card stat" href="#/money"><span class="stat-label">Spent this month</span><span class="stat-value muted">—</span></a>
      <a class="card stat" href="#/bills"><span class="stat-label">Bills due soon</span><span class="stat-value muted">—</span></a>
      <a class="card stat" href="#/debt"><span class="stat-label">Total debt</span><span class="stat-value muted">—</span></a>
    </div>

    <section class="card empty">
      <p class="eyebrow">Getting started</p>
      <p>Each section fills in as it is built. Your totals will appear here automatically.</p>
    </section>
  `;
}
