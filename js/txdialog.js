// One form for every money movement: expenses, income, transfers, bill payments, debt payments.
import { uid, escapeHtml, money, toast } from './utils.js';
import { openSplit } from './views/review.js';
import { storeName } from './categorize.js';
import { openDialog } from './dialog.js';
import { options } from './ui.js';
import { today, balance, ACCOUNT_TYPES, parseDate, coveredDates } from './finance.js';
import { shortDate } from './dates.js';
import { openFixer } from './attention.js';
import { bestDueDate, dueDates, runningSummary } from './paylink.js';
import { isRefundSource, isPaybackCategory, refundPickerHtml, isSplitIncome, suggestSameAmount } from './refunds.js';

const TYPES = [['expense', 'Expense'], ['income', 'Income'], ['transfer', 'Transfer']];

export function openTransactionDialog(store, { tx, preset = {}, title } = {}) {
  const s = store.state;
  const v = { type: 'expense', date: today(), ...preset, ...(tx || {}) };
  const accounts = s.accounts.filter((a) => !a.archived || a.id === v.accountId || a.id === v.toAccountId);
  const accountOpts = accounts.map((a) => ({ id: a.id, name: `${a.name} · ${a.type === 'credit' ? `${money(balance(s, a))} used` : money(balance(s, a))}` }));
  const cats = s.categories.filter((c) => !c.archived || c.id === v.category);
  const debts = s.debts.filter((d) => !d.archived || d.id === v.debtId);
  const goals = s.savingsGoals;
  const payees = [...new Set(s.transactions.map((t) => t.payee).filter(Boolean))].slice(-200);
  const lastAccount = s.transactions.length ? s.transactions[s.transactions.length - 1].accountId : '';
  if (!tx && !preset.accountId) v.accountId = accounts.some((a) => a.id === lastAccount) ? lastAccount : (accounts.find((a) => a.type === 'checking')?.id || '');

  openDialog({
    title: title || (tx ? 'Edit transaction' : 'Add transaction'),
    submitLabel: tx ? 'Save' : 'Add',
    extraButtons: tx ? `<button type="button" class="btn danger" data-delete>Delete</button>${tx.type !== 'transfer' ? '<button type="button" class="btn secondary" data-split>Split</button>' : ''}` : '',
    body: `
      <div class="segmented full" role="radiogroup" aria-label="Type">
        ${TYPES.map(([id, label]) => `<label class="seg-radio"><input type="radio" name="type" value="${id}" ${v.type === id ? 'checked' : ''}><span>${label}</span></label>`).join('')}
      </div>
      <label class="field">Amount
        <input class="amount-input" name="amount" type="number" inputmode="decimal" min="0" step="0.01" required value="${v.amount ?? ''}" placeholder="0.00">
      </label>
      <label class="field" data-show="expense income">Description
        <input name="payee" list="payee-list" maxlength="80" autocomplete="off" value="${escapeHtml(v.payee || '')}" placeholder="Store, person or what it was for">
        <datalist id="payee-list">${payees.map((p) => `<option value="${escapeHtml(p)}">`).join('')}</datalist>
      </label>
      <label class="field"><span data-label-from>Account</span>
        <select name="accountId">${options(accountOpts, v.accountId || '', { empty: accounts.length ? 'No account' : 'No accounts yet — add them under Money › Accounts' })}</select>
      </label>
      <label class="field" data-show="transfer">To account
        <select name="toAccountId">${options(accountOpts, v.toAccountId || '', { empty: 'Choose account' })}</select>
      </label>
      ${goals.length ? `
      <label class="field" data-show="transfer" data-goal>Toward savings goal
        <select name="goalId">${options(goals, v.goalId || '', { empty: 'None' })}</select>
      </label>` : ''}
      <label class="field" data-show="expense">Category
        <select name="category">${options(cats, v.category || 'other')}<option value="__new">+ Add new category…</option></select>
      </label>
      <label class="field" data-link-row>Which <span data-link-word>bill</span>?
        <select name="linkId"></select>
      </label>
      <div class="field" data-due-row hidden></div>
      ${tx?.splits?.length > 1 ? `<p class="muted small" data-show="expense">Split: ${tx.splits.map((p) => `${escapeHtml(s.categories.find((c) => c.id === p.category)?.name || 'Other')} ${money(p.amount)}`).join(' + ')}. Changing the category or amount here removes the split.</p>` : ''}
      ${tx && isSplitIncome(tx) ? `<p class="muted small" data-show="income">Split: ${tx.splits.map((p) => `${escapeHtml(s.incomeSources.find((x) => x.id === p.source)?.name || 'Other')} ${money(p.amount)}${p.note ? ` (${escapeHtml(p.note)})` : ''}`).join(' + ')}. Use Split to change the parts. Changing the income source or amount here removes the split.</p>` : ''}
      ${debts.length ? `
      <label class="field" data-show="expense" data-debt>Paying off debt
        <select name="debtId">${options(debts, v.debtId || '', { empty: 'None' })}<option value="__new">+ Add a new debt…</option></select>
      </label>` : ''}
      <label class="field" data-show="income">Income source
        <select name="source">${options(s.incomeSources, v.source || s.incomeSources[0]?.id)}<option value="__new">+ Add new income source…</option></select>
      </label>
      <div class="field" data-refund-wrap hidden>${refundPickerHtml(s, { selectedId: v.refundOf || '', excludeId: tx?.id })}</div>
      <div class="field" data-payback-wrap hidden>${refundPickerHtml(s, { selectedId: v.paybackOf || '', excludeId: tx?.id, kind: 'payback' })}</div>
      <label class="field">Date
        <input name="date" type="date" required value="${escapeHtml(v.date)}">
      </label>
      <label class="field">Notes
        <textarea class="note-input" name="note" rows="3" maxlength="1000" placeholder="Optional: anything else about this transaction">${escapeHtml(v.note || '')}</textarea>
      </label>`,
    onOpen(form, close) {
      const el = form.elements;
      let touched = { category: !!tx || !!preset.category, accountId: !!tx || !!preset.accountId };
      el.category?.addEventListener('change', () => { touched.category = true; });
      el.accountId.addEventListener('change', () => { touched.accountId = true; });

      // "+ Add new…" choices open the matching form, then pick what was added.
      const linkKind = () => (el.category.value === 'subscriptions' ? 'subscription' : 'bill');
      let linkValue = v.recurringId || '';
      const fillLinks = () => {
        const kind = linkKind();
        const list = store.state.recurring.filter((r) => r.kind === kind && (r.active !== false || r.id === linkValue));
        form.querySelector('[data-link-word]').textContent = kind;
        el.linkId.innerHTML = `<option value="">None</option>${list.map((r) => `<option value="${r.id}" ${r.id === linkValue ? 'selected' : ''}>${escapeHtml(r.name)}</option>`).join('')}<option value="__new">+ Add a new ${kind}…</option>`;
        if (!list.some((r) => r.id === linkValue)) el.linkId.value = '';
      };
      let srcValue = el.source.value;
      el.source.addEventListener('change', () => {
        if (el.source.value !== '__new') { srcValue = el.source.value; return; }
        el.source.value = srcValue;
        openFixer('source', store, null, {
          onSaved: (sid) => {
            el.source.innerHTML = `${options(store.state.incomeSources, sid)}<option value="__new">+ Add new income source…</option>`;
            srcValue = sid;
          },
        });
      });
      let catValue = el.category.value;
      el.category.addEventListener('change', () => {
        if (el.category.value !== '__new') { catValue = el.category.value; fillLinks(); return; }
        el.category.value = catValue;
        openFixer('category', store, null, {
          onSaved: (cid) => {
            const list = store.state.categories.filter((c) => !c.archived || c.id === cid);
            el.category.innerHTML = `${options(list, cid)}<option value="__new">+ Add new category…</option>`;
            catValue = cid;
            sync();
          },
        });
      });
      el.linkId.addEventListener('change', () => {
        if (el.linkId.value !== '__new') { linkValue = el.linkId.value; return; }
        el.linkId.value = linkValue;
        const d = el.date.value ? new Date(`${el.date.value}T12:00`) : new Date();
        openFixer('recurring', store, null, {
          kind: linkKind(), name: el.payee.value.trim(), amount: Number(el.amount.value) || '', accountId: el.accountId.value || undefined, dueDay: d.getDate(),
        }, { onSaved: (rid) => { linkValue = rid; fillLinks(); } });
      });
      let debtValue = el.debtId?.value || '';
      el.debtId?.addEventListener('change', () => {
        if (el.debtId.value !== '__new') { debtValue = el.debtId.value; return; }
        el.debtId.value = debtValue;
        openFixer('debt', store, null, {
          onSaved: (did) => {
            const list = store.state.debts.filter((x) => !x.archived || x.id === did);
            el.debtId.innerHTML = `${options(list, did, { empty: 'None' })}<option value="__new">+ Add a new debt…</option>`;
            debtValue = did;
          },
        });
      });

      const sync = () => {
        const type = el.type.value;
        form.querySelector('[data-link-row]').hidden = type !== 'expense' || !['bills', 'subscriptions'].includes(el.category.value);
        if (!form.querySelector('[data-link-row]').hidden) fillLinks();
        form.querySelectorAll('[data-show]').forEach((n) => { n.hidden = !n.dataset.show.split(' ').includes(type); });
        form.querySelector('[data-label-from]').textContent = type === 'transfer' ? 'From account' : type === 'income' ? 'Into account' : 'Paid with';
        const debtRow = form.querySelector('[data-debt]');
        if (debtRow) debtRow.hidden = type !== 'expense' || !(el.category.value === 'debt' || el.category.value === 'bills' || el.debtId.value);
        const goalRow = form.querySelector('[data-goal]');
        if (goalRow && type === 'transfer') {
          const to = s.accounts.find((a) => a.id === el.toAccountId.value);
          const from = s.accounts.find((a) => a.id === el.accountId.value);
          goalRow.hidden = !(to?.type === 'savings' || from?.type === 'savings');
        }
      };
      form.querySelectorAll('input[name="type"]').forEach((r) => r.addEventListener('change', sync));
      el.category?.addEventListener('change', sync);
      el.toAccountId.addEventListener('change', sync);
      el.accountId.addEventListener('change', sync);
      // Due dates this payment covers: tick more than one when a single payment covers several (e.g. two weeks of rent).
      const dueRow = form.querySelector('[data-due-row]');
      let dueSel = new Set(v.recurringId ? coveredDates(v) : []);
      const dueHint = () => {
        const n = dueRow.querySelectorAll('input:checked').length;
        const hint = dueRow.querySelector('[data-due-hint]');
        const amt = Math.round(parseFloat(el.amount.value) * 100) / 100;
        if (hint) hint.textContent = n > 1 && amt > 0 ? `${money(amt)} counts as ${money(Math.round((amt / n) * 100) / 100)} toward each of these ${n} dates.` : n > 1 ? `The payment is split equally across these ${n} dates.` : '';
      };
      const renderDue = () => {
        const linkId = el.type.value === 'expense' && !form.querySelector('[data-link-row]').hidden ? el.linkId.value : '';
        if (!linkId || linkId === '__new') { dueRow.hidden = true; return; }
        const running = runningSummary(store.state, linkId, el.amount.value, tx?.id);
        if (running) { dueRow.innerHTML = running; dueRow.hidden = false; return; }
        const when = el.date.value || today();
        const list = dueDates(store.state, linkId, { id: tx?.id, date: when });
        for (const k of dueSel) if (!list.some((d) => d.key === k)) list.push({ key: k, date: parseDate(k), before: 0, paid: false });
        list.sort((a, b) => a.key.localeCompare(b.key));
        if (!dueSel.size) { const best = bestDueDate(store.state, linkId, { id: tx?.id, date: when }); if (best) dueSel = new Set([best]); }
        dueRow.innerHTML = `<div class="field-label">Due dates this payment covers</div>
          ${list.map((d) => `<label class="check"><input type="checkbox" value="${d.key}" ${dueSel.has(d.key) ? 'checked' : ''}> ${shortDate(d.date)} · ${d.paid ? 'already paid' : d.before ? `${money(d.before)} paid so far` : 'unpaid'}</label>`).join('')}
          <p class="muted small" data-due-hint></p>`;
        dueRow.hidden = false;
        dueHint();
      };
      form.addEventListener('change', (e) => {
        if (e.target.closest('[data-due-row]')) { dueSel = new Set([...dueRow.querySelectorAll('input:checked')].map((i) => i.value)); dueHint(); return; }
        if (e.target === el.linkId) dueSel = new Set();
        if (['linkId', 'date', 'type', 'category'].includes(e.target.name)) renderDue();
      });
      el.amount.addEventListener('input', () => { if (dueRow.querySelector('.running')) renderDue(); else dueHint(); });
      const syncRefund = () => {
        const keptSplit = tx && isSplitIncome(tx) && el.source.value === tx.source;
        form.querySelector('[data-refund-wrap]').hidden = keptSplit || !(el.type.value === 'income' && isRefundSource(store.state, el.source.value));
        form.querySelector('[data-payback-wrap]').hidden = !(el.type.value === 'expense' && isPaybackCategory(store.state, el.category.value));
      };
      form.addEventListener('change', syncRefund);
      const suggest = () => { for (const wrap of form.querySelectorAll('[data-refund-wrap], [data-payback-wrap]')) suggestSameAmount(wrap, el.amount.value); };
      el.amount.addEventListener('input', suggest);
      suggest();
      syncRefund();
      sync();
      renderDue();

      // Remember category and account for repeat descriptions.
      el.payee.addEventListener('change', () => {
        const name = el.payee.value.trim().toLowerCase();
        if (!name) return;
        const prev = [...s.transactions].reverse().find((t) => t.payee?.toLowerCase() === name && t.type === el.type.value);
        if (!prev) return;
        if (!touched.category && prev.category && el.category) el.category.value = prev.category;
        if (!touched.accountId && prev.accountId && accounts.some((a) => a.id === prev.accountId)) el.accountId.value = prev.accountId;
        if (prev.type === 'income' && prev.source) el.source.value = prev.source;
        sync();
      });

      form.querySelector('[data-split]')?.addEventListener('click', () => {
        close();
        setTimeout(() => openSplit(store, store.state.transactions.find((t) => t.id === tx.id)), 50);
      });
      form.querySelector('[data-delete]')?.addEventListener('click', () => {
        if (!confirm(tx.recurringId ? 'Delete this payment? The bill will show as unpaid again.' : 'Delete this transaction?')) return;
        close();
        store.remove('transactions', tx.id);
        toast('Transaction deleted');
      });
      if (!tx) setTimeout(() => el.amount.focus(), 50);
    },
    onSubmit(form) {
      const el = form.elements;
      const type = el.type.value;
      const amount = Math.round(parseFloat(el.amount.value) * 100) / 100;
      if (!(amount > 0)) return 'Enter an amount greater than 0.';
      if (!el.date.value) return 'Choose a date.';
      const data = {
        type,
        amount,
        date: el.date.value,
        accountId: el.accountId.value || null,
        payee: type === 'transfer' ? '' : storeName(el.payee.value),
        note: el.note.value.trim(),
        category: type === 'expense' ? el.category.value : null,
        source: type === 'income' && el.source.value !== '__new' ? el.source.value || null : null,
        toAccountId: type === 'transfer' ? el.toAccountId.value || null : null,
        debtId: type === 'expense' && el.debtId && !form.querySelector('[data-debt]').hidden ? el.debtId.value || null : (type === 'expense' ? v.debtId || null : null),
        goalId: type === 'transfer' && el.goalId && !form.querySelector('[data-goal]').hidden ? el.goalId.value || null : null,
        refundOf: type === 'income' && isRefundSource(store.state, el.source.value) ? el.refundOf.value || null : null,
        paybackOf: type === 'expense' && isPaybackCategory(store.state, el.category.value) ? el.paybackOf.value || null : null,
        recurringId: null,
        review: false,
        dueDate: null,
      };
      // The bill or subscription this paid, and which due date (kept if it was already set).
      const linkId = type === 'expense' && !form.querySelector('[data-link-row]').hidden ? el.linkId.value : '';
      const ticked = [...form.querySelectorAll('[data-due-row] input:checked')].map((i) => i.value).sort();
      data.dueDates = null;
      if (linkId && linkId !== '__new') {
        data.recurringId = linkId;
        data.dueDate = ticked[0] || (v.recurringId === linkId && v.dueDate) || bestDueDate(store.state, linkId, { id: tx?.id, date: data.date });
        if (ticked.length > 1) data.dueDates = ticked;
      } else if (type !== 'expense' && v.recurringId) {
        // Scheduled income keeps its link.
        data.recurringId = v.recurringId;
        data.dueDate = v.dueDate || null;
      }
      if (data.debtId === '__new') data.debtId = null;
      if (data.category === '__new') data.category = 'other';
      if (type === 'transfer') {
        if (!data.accountId || !data.toAccountId) return 'Choose both accounts for a transfer.';
        if (data.accountId === data.toAccountId) return 'Choose two different accounts.';
      }
      if (tx?.splits) {
        const changed = type !== tx.type || amount !== tx.amount || (type === 'expense' ? data.category !== tx.category : data.source !== tx.source);
        if (changed) data.splits = null;
        else if (type === 'income') data.refundOf = null; // a split deposit links refunds part by part
      }
      if (tx) {
        const oldName = tx.payee; // read before saving: patch updates tx itself
        store.patch('transactions', tx.id, data);
        toast('Saved');
        if (oldName && data.payee && oldName !== data.payee) setTimeout(() => renameEverywhere(store, oldName, data.payee), 50);
      } else {
        store.add('transactions', { id: uid(), ...data, createdAt: new Date().toISOString() });
        toast(`${type === 'expense' ? 'Expense' : type === 'income' ? 'Income' : 'Transfer'} of ${money(amount)} added`);
      }
      return undefined;
    },
  });
}

// After renaming one transaction: offer to rename every one with the old name, and remember it for imports.
export function renameEverywhere(store, oldName, newName) {
  const from = oldName.trim().toLowerCase();
  const others = store.state.transactions.filter((t) => t.payee && t.payee.trim().toLowerCase() === from);
  const n = others.length;
  openDialog({
    title: 'Rename everywhere?',
    submitLabel: 'Rename all',
    cancelLabel: 'Just this one',
    body: `<p>${n ? `Change ${n === 1 ? 'the other transaction' : `all ${n} other transactions`} named <strong>${escapeHtml(oldName)}</strong> to <strong>${escapeHtml(newName)}</strong>?` : `Always use <strong>${escapeHtml(newName)}</strong> for <strong>${escapeHtml(oldName)}</strong>?`}</p>
      <p class="muted small">Bank imports named ${escapeHtml(oldName)} will use the new name too. You can undo this in Settings › Store names.</p>`,
    onSubmit() {
      store.sameAction();
      const to = newName.trim();
      const toKey = to.toLowerCase();
      store.update((st) => {
        for (const t of st.transactions) if (t.payee && t.payee.trim().toLowerCase() === from) t.payee = to;
        const list = (st.payeeNames || []).filter((r) => r.from !== from && r.from !== toKey);
        for (const r of list) if (r.to.toLowerCase() === from) r.to = to; // earlier renames follow along
        if (from !== toKey) list.push({ id: uid(), from, to, createdAt: new Date().toISOString() });
        st.payeeNames = list;
      });
      toast(n ? `Renamed ${n + 1} transactions` : 'Name saved');
      return undefined;
    },
  });
}

export { ACCOUNT_TYPES };
