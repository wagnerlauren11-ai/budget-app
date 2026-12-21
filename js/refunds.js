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
export const isRefund = (s, t) => t.type === 'income' && isRefundSource(s, t.source);

// How much has been refunded on a withdrawal, and what it cost after refunds.
export function refundedOn(s, expenseId) {
  return r2((s.transactions || []).reduce((a, t) => a + (t.type === 'income' && t.refundOf === expenseId ? Number(t.amount) || 0 : 0), 0));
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
  return `${MONTHS[m - 1] ? MONTHS[m - 1][0].toUpperCase() + MONTHS[m - 1].slice(1) : ''} ${d}, ${y}`;
};

export function refundCandidates(s, excludeId) {
  return [...(s.transactions || []), ...(s.imports || [])]
    .filter((t) => t.type === 'expense' && t.id !== excludeId)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 400);
}

// mode "local": a form picks it into a hidden input. Otherwise each row fires data-action="pick-refund".
export function refundPickerHtml(s, { selectedId = '', excludeId = '', mode = 'local', ownerId = '' } = {}) {
  const chosen = selectedId && [...(s.transactions || []), ...(s.imports || [])].find((t) => t.id === selectedId);
  const summary = chosen
    ? `<div class="refund-chosen"><span><strong>${esc(chosen.payee || 'Withdrawal')}</strong><span class="muted small block">${label(chosen)} · ${fmt(chosen.amount)}</span></span><button type="button" class="btn-link small" data-refund-change ${mode === 'local' ? '' : `data-action="change-refund" data-id="${esc(ownerId)}"`}>Change</button></div>`
    : '';
  const rows = refundCandidates(s, excludeId).map((t) => {
    const already = refundedOn(s, t.id);
    const attrs = mode === 'local' ? `data-refund-pick="${t.id}"` : `data-refund-pick="${t.id}" data-action="pick-refund" data-id="${esc(ownerId)}" data-expense="${t.id}"`;
    return `<button type="button" class="refund-row" ${attrs} data-hay="${esc(haystack(t))}">
      <span><strong>${esc(t.payee || 'Withdrawal')}</strong><span class="muted small block">${label(t)}${already ? ` · ${fmt(already)} refunded so far` : ''}</span></span>
      <span class="amt">&minus;${fmt(t.amount)}</span></button>`;
  }).join('');
  return `
    <div class="refund-picker" data-refund-picker data-mode="${mode}">
      <input type="hidden" name="refundOf" value="${esc(selectedId)}">
      <div class="field-label">Which purchase was refunded?</div>
      <p class="muted small">Refunds and payback aren't counted as income. They're subtracted from the withdrawal you choose.</p>
      <div class="refund-chosen-wrap">${summary}</div>
      <div class="refund-find" ${chosen ? 'hidden' : ''}>
        <input type="search" data-refund-search placeholder="Search by name or date (Target, Dec 21, 12/21)" autocomplete="off" aria-label="Search withdrawals">
        <div class="refund-list" role="listbox">${rows || '<p class="muted small">No withdrawals to choose from yet.</p>'}</div>
        <p class="muted small refund-none" hidden>No withdrawals match.</p>
      </div>
      ${chosen ? '' : '<p class="small text-warn">Not linked yet: until you choose one, this money is left out of income and doesn\'t reduce any purchase.</p>'}
    </div>`;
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
      root.querySelector('[name=refundOf]').value = '';
      root.querySelector('.refund-chosen-wrap').innerHTML = '';
      root.querySelector('.refund-find').hidden = false;
      return;
    }
    const row = e.target.closest('[data-refund-pick]');
    if (!row || root.dataset.mode !== 'local') return;
    root.querySelector('[name=refundOf]').value = row.dataset.refundPick;
    root.querySelector('.refund-chosen-wrap').innerHTML = `<div class="refund-chosen"><span>${row.querySelector('span').innerHTML}</span><button type="button" class="btn-link small" data-refund-change>Change</button></div>`;
    root.querySelector('.refund-find').hidden = true;
    root.querySelector('.text-warn')?.remove();
  });
}
