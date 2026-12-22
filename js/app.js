import { store } from './store.js';
import { toast } from './utils.js';
import { renderDashboard } from './views/dashboard.js';
import { renderSettings } from './views/settings.js';
import { renderTime } from './views/time.js';
import { renderMoney } from './views/money.js';
import { renderBills } from './views/bills.js';
import { renderDebt } from './views/debt.js';
import { renderMore } from './views/more.js';
import { openTransactionDialog } from './txdialog.js';
import { runAutopay } from './autopay.js';
import { checkReminders } from './reminders.js';
import { runFixups } from './fixups.js';
import { applyScheme } from './schemes.js';
import { openLastAction } from './lastaction.js';
import { versionLabel } from './version.js';

const ICONS = {
  home: '<path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  time: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/>',
  money: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  bills: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>',
  debt: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
};

const routes = [
  { path: 'dashboard', label: 'Home', icon: 'home', render: renderDashboard },
  { path: 'time', label: 'Time', icon: 'time', render: renderTime },
  { path: 'money', label: 'Money', icon: 'money', render: renderMoney },
  { path: 'bills', label: 'Bills', icon: 'bills', render: renderBills },
  { path: 'debt', label: 'Debt', icon: 'debt', render: renderDebt },
  { path: 'more', label: 'More', icon: 'more', render: renderMore },
  { path: 'settings', label: 'Settings', icon: 'settings', render: renderSettings, hidden: true, parent: 'more' },
];

const nav = document.getElementById('nav');
const main = document.getElementById('main');

function icon(name) {
  return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

function currentRoute() {
  const [path, sub] = location.hash.replace(/^#\/?/, '').split('?')[0].split('/');
  return { route: routes.find((r) => r.path === path) || routes[0], sub };
}

function renderNav(active) {
  nav.innerHTML = `
    <div class="nav-brand">${icon('money')}<span>Budget</span></div>
    ${routes.filter((r) => !r.hidden).map((r) => {
      const on = r === active || r.path === active.parent;
      return `
      <a href="#/${r.path}" class="nav-link${on ? ' active' : ''}" ${on ? 'aria-current="page"' : ''}>
        ${icon(r.icon)}<span>${r.label}</span>${r.path === 'time' && store.state.activeTimer ? '<span class="nav-dot" title="Stopwatch running"></span>' : ''}${r.path === 'money' && store.state.imports.length ? `<span class="nav-count" title="Transactions to review">${store.state.imports.length}</span>` : ''}
      </a>`;
    }).join('')}
  `;
}

let lastPath = null;
function render() {
  const { route, sub } = currentRoute();
  renderNav(route);
  // Keep scroll position on data changes; reset it when switching sections.
  const key = `${route.path}/${sub || ''}`;
  const switching = key !== lastPath;
  main.onclick = null;
  main.onchange = null;
  main.oninput = null;
  main.onkeydown = null;
  route.render(main, store, sub);
  if (switching) {
    window.scrollTo(0, 0);
    document.title = route.path === 'dashboard' ? 'Budget' : `${route.label} · Budget`;
    lastPath = key;
  }
}

// "Review last action" sits at the bottom of every screen, even after a page redraws part of itself.
const lastBar = document.createElement('div');
lastBar.className = 'last-action-bar';
// The version line sits under it, so every page ends with it.
lastBar.innerHTML = `<button type="button" class="btn secondary">Review last action</button><p class="app-version">${versionLabel()}</p>`;
lastBar.firstChild.addEventListener('click', () => openLastAction(store));
new MutationObserver(() => { if (main.lastElementChild !== lastBar) main.appendChild(lastBar); }).observe(main, { childList: true });

// Quick add: record an expense from any screen.
const fab = document.createElement('button');
fab.type = 'button';
fab.className = 'fab';
fab.setAttribute('aria-label', 'Add an expense');
fab.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
fab.addEventListener('click', () => openTransactionDialog(store));
document.body.appendChild(fab);

function applyTheme() {
  const theme = store.state.settings.theme;
  if (theme === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', theme);
  applyScheme(store.state.settings.colorScheme);
}

store.onSaveError(() => toast('Could not save — this browser may be out of storage space.'));
store.subscribe(() => {
  applyTheme();
  render();
});
window.addEventListener('hashchange', render);

// Stop pinch-zoom on iPhone (Safari ignores the viewport setting for pinches).
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

// Number boxes that show 0 clear when tapped, so there's nothing to delete before typing.
// If you leave without typing, the 0 comes back.
document.addEventListener('focusin', (e) => {
  const el = e.target;
  if (el instanceof HTMLInputElement && el.type === 'number' && el.value !== '' && Number(el.value) === 0) {
    el.dataset.wasZero = el.value;
    el.value = '';
  }
});
document.addEventListener('focusout', (e) => {
  const el = e.target;
  if (el instanceof HTMLInputElement && el.dataset.wasZero != null) {
    if (el.value === '') el.value = el.dataset.wasZero;
    delete el.dataset.wasZero;
  }
});

applyTheme();
runFixups(store);
runAutopay(store);
checkReminders(store.state);
store.subscribe(() => checkReminders(store.state)); // keeps the icon badge current as bills are paid
render();

// Catch autopay dates that pass while the app sits open or in the background.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { runAutopay(store); checkReminders(store.state); }
});

// Ask the browser not to clear this app's data when space runs low.
navigator.storage?.persist?.();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Offline support unavailable', err));
}
