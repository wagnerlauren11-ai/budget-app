// Records autopay bills and automatic income on their dates, so you don't have to.
import { uid } from './utils.js';
import { addDays, startOfDay, dayKey } from './dates.js';
import { occurrences, paymentFor, parseDate } from './finance.js';

export function runAutopay(store) {
  const s = store.state;
  const now = startOfDay(new Date());
  const created = [];
  for (const item of s.recurring) {
    if (!item.autopay || item.active === false || !(Number(item.amount) > 0) || !item.accountId) continue;
    const from = item.autopayFrom ? parseDate(item.autopayFrom) : now;
    for (const date of occurrences(item, { start: from, end: addDays(now, 1) })) {
      if (paymentFor(s, item, date)) continue;
      const income = item.kind === 'income';
      created.push({
        id: uid(),
        type: income ? 'income' : 'expense',
        amount: Number(item.amount),
        date: dayKey(date),
        accountId: item.accountId,
        category: income ? null : item.kind === 'subscription' ? 'subscriptions' : 'bills',
        source: income ? item.source : null,
        payee: item.name,
        debtId: item.debtId || null,
        recurringId: item.id,
        dueDate: dayKey(date),
        note: '',
        auto: true,
        createdAt: new Date().toISOString(),
      });
    }
  }
  if (created.length) store.update((st) => st.transactions.push(...created), { silent: true });
  return created.length;
}
