import { store } from './store.js';
import { toast } from './utils.js';
import { renderDashboard } from './views/dashboard.js';
import { renderSettings } from './views/settings.js';
import { placeholder } from './views/placeholder.js';

const ICONS = {
  home: '<path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  time: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/>',
  money: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  bills: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>',
  debt: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
};

const routes = [
  { path: 'dashboard', label: 'Home', icon: 'home', render: renderDashboard },
  {
    path: 'time', label: 'Time', icon: 'time',
    render: placeholder('Time tracking', 2, [
      'Projects with their own pay rate',
      'Stopwatch that keeps running when the app is closed',
      'Hours and earnings by day of week, month and year, with charts',
    ]),
  },
  {
    path: 'money', label: 'Money', icon: 'money',
    render: placeholder('Accounts & transactions', 3, [
      'Debit and credit cards with running balances',
      'Quick expense and deposit entry',
      'Spending charts by category and account',
    ]),
  },
  {
    path: 'bills', label: 'Bills', icon: 'bills',
    render: placeholder('Monthly bills', 4, [
      'Recurring bills with due dates',
      'Calendar of what is due and what is paid',
      'Marking a bill paid records the expense for you',
    ]),
  },
  {
    path: 'debt', label: 'Debt', icon: 'debt',
    render: placeholder('Debt payoff', 5, [
      'Credit cards plus collections, car, taxes and medical bills',
      'Payoff plan that targets the highest interest rate first',
      'Projected debt-free date and interest saved',
    ]),
  },
  { path: 'settings', label: 'Settings', icon: 'settings', render: renderSettings },
];

const nav = document.getElementById('nav');
const main = document.getElementById('main');

function icon(name) {
  return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

function currentRoute() {
  const path = location.hash.replace(/^#\/?/, '').split('?')[0];
  return routes.find((r) => r.path === path) || routes[0];
}

function renderNav(active) {
  nav.innerHTML = `
    <div class="nav-brand">${icon('money')}<span>Budget</span></div>
    ${routes.map((r) => `
      <a href="#/${r.path}" class="nav-link${r === active ? ' active' : ''}" ${r === active ? 'aria-current="page"' : ''}>
        ${icon(r.icon)}<span>${r.label}</span>
      </a>`).join('')}
  `;
}

let lastPath = null;
function render() {
  const route = currentRoute();
  renderNav(route);
  // Keep scroll position on data changes; reset it when switching sections.
  const switching = route.path !== lastPath;
  route.render(main, store);
  if (switching) {
    window.scrollTo(0, 0);
    document.title = route.path === 'dashboard' ? 'Budget' : `${route.label} · Budget`;
    lastPath = route.path;
  }
}

function applyTheme() {
  const theme = store.state.settings.theme;
  if (theme === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', theme);
}

store.onSaveError(() => toast('Could not save — this browser may be out of storage space.'));
store.subscribe(() => {
  applyTheme();
  render();
});
window.addEventListener('hashchange', render);

applyTheme();
render();

// Ask the browser not to clear this app's data when space runs low.
navigator.storage?.persist?.();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Offline support unavailable', err));
}
