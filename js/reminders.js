// Due-date reminders.
// Without a server, a phone can't wake the app on a schedule, so reminders are checked
// whenever the app is opened or brought back to the front. Each bill is announced once a day.
// The home-screen icon badge shows how many bills are due or overdue (where the phone supports it).
import { addDays, startOfDay, dayKey } from './dates.js';
import { schedule } from './finance.js';
import { money } from './utils.js';

const SENT_KEY = 'budget-app-reminded'; // device-only bookkeeping, not part of backups

export const notificationsSupported = () => 'Notification' in window;
export const permission = () => (notificationsSupported() ? Notification.permission : 'unsupported');

// Bills and subscriptions that are unpaid and due within `days` days (or overdue in the last 60).
export function dueSoon(s, days) {
  const today = startOfDay(new Date());
  return schedule(s, { start: addDays(today, -60), end: addDays(today, days + 1) }, ['bill', 'subscription'])
    .filter((o) => !o.paid && o.days <= days);
}

function reminderText(o) {
  if (o.days < 0) return `${money(o.item.amount)} was due ${o.date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  if (o.days === 0) return `${money(o.item.amount)} is due today`;
  if (o.days === 1) return `${money(o.item.amount)} is due tomorrow`;
  return `${money(o.item.amount)} is due ${o.date.toLocaleDateString(undefined, { weekday: 'long' })}`;
}

// Checks run one at a time so two quick changes can't send the same reminder twice.
let queue = Promise.resolve(0);
export function checkReminders(s) {
  queue = queue.then(() => runCheck(s), () => runCheck(s));
  return queue;
}

async function runCheck(s) {
  const days = s.settings.remindDays;
  const list = days == null ? [] : dueSoon(s, days);

  // App icon badge (iPhone home-screen apps on iOS 16.4+, Android, desktop).
  try {
    if (days == null) await navigator.clearAppBadge?.();
    else if (list.length) await navigator.setAppBadge?.(list.length);
    else await navigator.clearAppBadge?.();
  } catch { /* badge not allowed: ignore */ }

  if (!list.length || permission() !== 'granted') return 0;

  const today = dayKey(new Date());
  let sent;
  try { sent = JSON.parse(localStorage.getItem(SENT_KEY)) || {}; } catch { sent = {}; }
  if (sent.day !== today) sent = { day: today, keys: [] };

  const fresh = list.filter((o) => !sent.keys.includes(`${o.item.id}|${dayKey(o.date)}`));
  if (!fresh.length) return 0;

  sent.keys.push(...fresh.map((o) => `${o.item.id}|${dayKey(o.date)}`));
  localStorage.setItem(SENT_KEY, JSON.stringify(sent));

  const reg = await navigator.serviceWorker?.getRegistration?.();
  const show = (title, body, tag) => {
    const opts = { body, tag, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: './#/bills' } };
    if (reg?.showNotification) return reg.showNotification(title, opts);
    return new Notification(title, opts);
  };

  if (fresh.length === 1) {
    const o = fresh[0];
    await show(o.days < 0 ? `Overdue: ${o.item.name}` : o.item.name, reminderText(o), `bill-${o.item.id}`);
  } else {
    const total = fresh.reduce((a, o) => a + Number(o.item.amount), 0);
    const overdue = fresh.filter((o) => o.days < 0).length;
    await show(
      `${fresh.length} bills need attention`,
      `${fresh.map((o) => o.item.name).join(', ')} · ${money(total)} total${overdue ? ` · ${overdue} overdue` : ''}`,
      'bills-summary',
    );
  }
  return fresh.length;
}

export async function askPermission() {
  if (!notificationsSupported()) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  return Notification.requestPermission();
}
