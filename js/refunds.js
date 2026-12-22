// Refunds / payback: money that comes back for something you bought. It is not income. It is linked to the
// withdrawal it refunds (t.refundOf = that withdrawal's id) and subtracted from it in totals and budgets.
// Self-contained on purpose (no imports) so finance.js can use it without import loops.

const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = (n) => `$${(Number(n) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// An income source counts as "Refunds / payback" by its name.
export const isRefundSource = (s, sourceId) => {
  const name = (s.incomeSources || []).find((x) => x.id === sourceId)?.name || '';
  return /refund|pay ?back/i.test(name);
};
// Only these income sources count toward total income (by name): Remote job, Babysitting, Other earned income.
// Plain "Other", Grocery Money, Refunds / payback, Borrowed funds and anything else don't.
export const countsAsIncome = (s, sourceId) => /remote|babysit|other earned/i.test((s.incomeSources || []).find((x) => x.id === sourceId)?.name || '');
export const isGroceryMoneySource = (s, sourceId) => /grocer/i.test((s.incomeSources || []).find((x) => x.id === sourceId)?.name || '');
// A deposit can be split between income sources: t.splits = [{ source, amount, note, refundOf }].
// Everything that reads a deposit's source goes through these parts.
export function incomeParts(t) {
  if (t.type !== 'income') return [];
  if (Array.isArray(t.splits) && t.splits.length > 1) return t.splits.map((p) => ({ source: p.source, amount: Number(p.amount) || 0, note: p.note || '', refundOf: p.refundOf || null }));
  return [{ source: t.source, amount: Number(t.amount) || 0, note: '', refundOf: t.refundOf || null }];
}
export const isSplitIncome = (t) => t.type === 'income' && Array.isArray(t.splits) && t.splits.length > 1;
export const isRefund = (s, t) => incomeParts(t).some((p) => isRefundSource(s, p.source));

// Payback: you borrowed money ("Borrowed funds" income source, never counted as income) and a withdrawal in the
// "Payback" category pays it back (t.paybackOf = the borrowed deposit's id). The payback counts as spending.
export const isBorrowedSource = (s, sourceId) => /borrow/i.test((s.incomeSources || []).find((x) => x.id === sourceId)?.name || '');
export const isBorrowed = (s, t) => incomeParts(t).some((p) => isBorrowedSource(s, p.source));
export const borrowedAmount = (s, t) => r2(incomeParts(t).reduce((a, p) => a + (isBorrowedSource(s, p.source) ? p.amount : 0), 0));
export const isPaybackCategory = (s, catId) => /pay ?back/i.test((s.categories || []).find((c) => c.id === catId)?.name || '');
export const paidBackOn = (s, depositId) => r2((s.transactions || []).reduce((a, t) => a + (t.type === 'expense' && t.paybackOf === depositId ? Number(t.amount) || 0 : 0), 0));

// How much has been refunded on a withdrawal, and what it cost after refunds.
export function refundedOn(s, expenseId) {
  return r2((s.transactions || []).reduce((a, t) => a + incomeParts(t).reduce((b, p) => b + (p.refundOf === expenseId ? p.amount : 0), 0), 0));
}
export const netAmount = (s, t) => Math.max(0, r2(t.amount - refundedOn(s, t.id)));
// Fraction of a withdrawal that is still spent (for splits and category totals).
export function keptShare(s, t) {
  const refunded = refundedOn(s, t.id);
  return refunded > 0 && t.amount > 0 ? Math.max(0, (t.amount - refunded) / t.amount) : 1;
}

// ---------- Picker: search for the withdrawal a refund is for ----------
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function haystack(t) {
  const [y, m, d] = String(t.date || '').split('-');
  const mon = MONTHS[Number(m) - 1] || '';
  return [t.payee, t.raw, t.date, `${mon} ${Number(d)}`, `${Number(m)}/${Number(d)}`, `${Number(m)}/${Number(d)}/${y}`, `${Number(d)} ${mon}`, y, String(t.amount)]
    .join(' ').toLowerCase();
}
const label = (t) => {
  const [y, m, d] = String(t.date || '').split('-').map(Number);
  return `${m}/${d}/${String(y).slice(2)}`;
};

const sameAmount = (a, b) => Number(a) > 0 && Math.abs(Number(a) - Number(b)) < 0.005;

// Newest first, with any of the same amount as the money coming back (or going back) at the top.
export function refundCandidates(s, excludeId, kind = 'refund', amount = 0) {
  return [...(s.transactions || []), ...(s.imports || [])]
    .filter((t) => t.id !== excludeId && (kind === 'payback' ? isBorrowed(s, t) : t.type === 'expense'))
    .sort((a, b) => sameAmount(amount, b.amount) - sameAmount(amount, a.amount) || String(b.date).localeCompare(String(a.date)))
    .slice(0, 400);
}

// mode "local": a form picks it into a hidden input. Otherwise each row fires data-action="pick-refund".
export function refundPickerHtml(s, { selectedId = '', excludeId = '', mode = 'local', ownerId = '', kind = 'refund', amount = 0 } = {}) {
  const pay = kind === 'payback';
  const chosen = selectedId && [...(s.transactions || []), ...(s.imports || [])].find((t) => t.id === selectedId);
  const summary = chosen
    ? `<div class="refund-chosen"><span><strong>${esc(chosen.payee || 'Withdrawal')}</strong><span class="muted small block">${label(chosen)} · ${fmt(chosen.amount)}${pay ? ` · ${fmt(paidBackOn(s, chosen.id))} paid back so far` : ''}</span></span><button type="button" class="btn-link small" data-refund-change ${mode === 'local' ? '' : `data-action="change-refund" data-id="${esc(ownerId)}"`}>Change</button></div>`
    : '';
  const list = refundCandidates(s, excludeId, kind, amount);
  // Each row remembers its place by date, so the order can follow the amount as you type it.
  const byDate = [...list].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const rows = list.map((t) => {
    const already = pay ? paidBackOn(s, t.id) : refundedOn(s, t.id);
    const attrs = mode === 'local' ? `data-refund-pick="${t.id}"` : `data-refund-pick="${t.id}" data-action="pick-refund" data-id="${esc(ownerId)}" data-expense="${t.id}"`;
    return `<button type="button" class="refund-row" ${attrs} data-hay="${esc(haystack(t))}" data-amount="${Number(t.amount) || 0}" data-order="${byDate.indexOf(t)}">
      <span><strong>${esc(t.payee || 'Withdrawal')}</strong><span class="muted small block">${label(t)}${already ? ` · ${fmt(already)} ${pay ? 'paid back' : 'refunded'} so far` : ''}</span></span>
      <span class="amt">${pay ? '+' : '&minus;'}${fmt(t.amount)}<span class="chip ok same-chip" ${sameAmount(amount, t.amount) ? '' : 'hidden'}>Same amount</span></span></button>`;
  }).join('');
  return `
    <div class="refund-picker" data-refund-picker data-mode="${mode}">
      <input type="hidden" name="${pay ? 'paybackOf' : 'refundOf'}" value="${esc(selectedId)}">
      <div class="field-label">${pay ? 'Which borrowed money are you paying back?' : 'Which purchase was refunded?'}</div>
      <p class="muted small">${pay ? "Borrowed funds aren't counted as income. This payment counts as spending, and it's tracked against the deposit you choose." : "Refunds and payback aren't counted as income. They're subtracted from the withdrawal you choose."}</p>
      <div class="refund-chosen-wrap">${summary}</div>
      <div class="refund-find" ${chosen ? 'hidden' : ''}>
        <input type="search" data-refund-search placeholder="${pay ? 'Search borrowed deposits by name or date (12/21)' : 'Search by name or date (Target, Dec 21, 12/21)'}" autocomplete="off" aria-label="${pay ? 'Search borrowed deposits' : 'Search withdrawals'}">
        <div class="refund-list" role="listbox">${rows || `<p class="muted small">${pay ? 'No borrowed deposits yet. Record the borrowed money first (income source: Borrowed funds).' : 'No withdrawals to choose from yet.'}</p>`}</div>
        <p class="muted small refund-none" hidden>Nothing matches.</p>
      </div>
      ${chosen ? '' : `<p class="small text-warn">Not linked yet: ${pay ? 'until you choose one, this payment isn\'t tracked against any borrowed money.' : 'until you choose one, this money is left out of income and doesn\'t reduce any purchase.'}</p>`}
    </div>`;
}

// Re-order a picker when the amount changes (typing an amount, or a split part).
export function suggestSameAmount(root, amount) {
  const list = root?.querySelector('.refund-list');
  if (!list) return;
  const rows = [...list.querySelectorAll('.refund-row')];
  const same = (r) => sameAmount(amount, r.dataset.amount);
  rows.sort((a, b) => same(b) - same(a) || a.dataset.order - b.dataset.order).forEach((r) => {
    r.querySelector('.same-chip').hidden = !same(r);
    list.appendChild(r);
  });
}

// One set of listeners for every picker (forms and Review).
if (typeof document !== 'undefined') {
  document.addEventListener('input', (e) => {
    const input = e.target.closest?.('[data-refund-search]');
    if (!input) return;
    const q = input.value.trim().toLowerCase();
    const root = input.closest('[data-refund-picker]');
    let shown = 0;
    for (const row of root.querySelectorAll('.refund-row')) {
      const ok = !q || q.split(/\s+/).every((w) => row.dataset.hay.includes(w));
      row.hidden = !ok;
      if (ok) shown += 1;
    }
    root.querySelector('.refund-none').hidden = shown > 0;
  });
  document.addEventListener('click', (e) => {
    const root = e.target.closest?.('[data-refund-picker]');
    if (!root) return;
    if (e.target.closest('[data-refund-change]') && root.dataset.mode === 'local') {
      root.querySelector('input[type=hidden]').value = '';
      root.querySelector('.refund-chosen-wrap').innerHTML = '';
      root.querySelector('.refund-find').hidden = false;
      return;
    }
    const row = e.target.closest('[data-refund-pick]');
    if (!row || root.dataset.mode !== 'local') return;
    root.querySelector('input[type=hidden]').value = row.dataset.refundPick;
    root.querySelector('.refund-chosen-wrap').innerHTML = `<div class="refund-chosen"><span>${row.querySelector('span').innerHTML}</span><button type="button" class="btn-link small" data-refund-change>Change</button></div>`;
    root.querySelector('.refund-find').hidden = true;
    root.querySelector('.text-warn')?.remove();
  });
}
