// Review imported transactions: first by store (one tap per group), then one at a time,
// then an overview of everything by date with an "Upload all" button. Imports wait in
// state.imports and don't count anywhere until they're uploaded.
// Also the "Always file this here?" rule prompt and the split dialog.
import { uid, escapeHtml, money, toast } from '../utils.js';
import { openDialog } from '../dialog.js';
import { openFixer } from '../attention.js';
import { linkable, linkOptions, linkOf, dueDates, bestDueDate, applyLink, finalizeLinked, LINK_KINDS, recurringFromPayment, runningSummary, rentMonthSelect } from '../paylink.js';
import { options } from '../ui.js';
import { shortDate } from '../dates.js';
import { isRefundSource, isPaybackCategory, refundPickerHtml, isSplitIncome, suggestSameAmount } from '../refunds.js';
import { parseDate, round2 } from '../finance.js';
import { refLabel, cleanPayee } from '../csvimport.js';
import { toReview, storeKey, isUnsure, ruleFor, storeName, setDirection, renamedPayee, zelleSource } from '../categorize.js';

const ui = { phase: null, skipped: [], picked: {}, link: {}, groupLink: {}, viewId: null, refundOf: {}, history: [], always: {}, alwaysPast: {}, listOpen: false, listSort: 'date', listSearch: '', ovSort: 'date', ovSearch: '', backTo: null };

// Where you are in Review (stores or one at a time, skipped charges, the category you picked but haven't
// confirmed yet) is kept on this device, so closing and reopening the app puts you back where you were.
const UI_KEY = 'budget-review-position';
try {
  const saved = JSON.parse(localStorage.getItem(UI_KEY) || 'null');
  if (saved && typeof saved === 'object') {
    for (const k of Object.keys(ui)) if (saved[k] !== undefined) ui[k] = saved[k];
  }
} catch { /* start fresh */ }
// After Skip or Looks right, the next transaction's card is scrolled to the top of the screen
// (the page header stays above; scroll up to see it).
let scrollNext = false;
export function takeScrollToCard() { const v = scrollNext; scrollNext = false; return v; }
const saveUi = () => { try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch { /* storage full or blocked */ } };
if (typeof window !== 'undefined') window.addEventListener('pagehide', saveUi);

const cats = (s) => s.categories.filter((c) => !c.archived && c.auto !== 'savings');
const catName = (s, id) => s.categories.find((c) => c.id === id)?.name || 'Other';
const acctName = (s, id) => s.accounts.find((a) => a.id === id)?.name || '';
const sourceName = (s, id) => s.incomeSources.find((x) => x.id === id)?.name || 'Other';
const splitLabel = (s, t) => `Split: ${t.splits.map((p) => `${escapeHtml(t.type === 'income' ? sourceName(s, p.source) : catName(s, p.category))} ${money(p.amount)}${p.note ? ` (${escapeHtml(p.note)})` : ''}`).join(' + ')}`;
const dateLabel = (k) => shortDate(k);

// Swiped out of its store group: just this time (t.ungrouped), or always (state.noGroup).
const descOf = (t) => t.raw || t.payee || '';
const keptOut = (s, t, k) => t.ungrouped || (s.noGroup || []).some((r) => r.key === k && r.raw === descOf(t));

// Zelle payments are always reviewed one at a time, never in a store group.
const isZelle = (t) => /zelle/i.test(`${t.raw || ''} ${t.payee || ''} ${t.refDesc || ''}`);

function groupsOf(s) {
  const map = new Map();
  for (const t of toReview(s)) {
    if (t.type !== 'expense' || isZelle(t)) continue;
    // Only charges with exactly the same bank description are grouped.
    const k = descOf(t).trim().replace(/\s+/g, ' ');
    if (keptOut(s, t, k)) continue;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(t);
  }
  return [...map.entries()].filter(([, list]) => list.length > 1).map(([key, list]) => {
    const counts = {};
    for (const t of list) counts[t.category || 'other'] = (counts[t.category || 'other'] || 0) + 1;
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
    const names = {};
    for (const t of list) names[t.payee] = (names[t.payee] || 0) + 1;
    return {
      key, list, counts,
      name: Object.entries(names).sort((a, b) => b[1] - a[1])[0][0],
      total: round2(list.reduce((a, t) => a + t.amount, 0)),
      suggested: top,
      unsure: list.some(isUnsure) && !list.some((t) => t.guess === 'rule'),
    };
  }).sort((a, b) => b.list.length - a.list.length || b.total - a.total);
}

// ---------- One at a time: the order ----------
// A deposit's suggested source: the one you chose last time for the same name or bank description.
function suggestedSource(s, t) {
  const zelle = zelleSource(s, t.payee, t.raw, t.refDesc, t.note);
  if (zelle) return zelle;
  const same = (a, b) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
  const rank = (x) => ui.history.indexOf(x.id);
  const chosen = [...s.transactions, ...s.imports.filter((x) => !x.review).sort((a, b) => rank(a) - rank(b))]
    .filter((x) => x.id !== t.id && x.type === 'income' && x.source && !x.splits && !x.review);
  const match = chosen.reverse().find((x) => same(x.payee, t.payee) || same(x.raw, t.raw));
  return match?.source || t.source || null;
}

// Still to review: first the charges left over from store groups, then everything else, each set in
// suggested-category order (A to Z; withdrawals, then deposits; no suggestion last). Skipped go to the back.
function queueOf(s, all) {
  const desc = (t) => descOf(t).trim().replace(/\s+/g, ' ');
  const count = {};
  for (const t of s.imports) if (t.type === 'expense' && !isZelle(t)) count[desc(t)] = (count[desc(t)] || 0) + 1;
  const fromGroup = (t) => t.ungrouped || (t.type === 'expense' && !isZelle(t) && count[desc(t)] > 1);
  const key = (t) => {
    const income = t.type === 'income';
    const source = income ? suggestedSource(s, t) : null;
    const none = income ? !source : t.guess === 'none';
    return [fromGroup(t) ? 0 : 1, none ? 2 : income ? 1 : 0, none ? '' : income ? sourceName(s, source) : catName(s, t.category)];
  };
  const keys = new Map(all.map((t) => [t.id, key(t)]));
  const order = (a, b) => {
    const [g1, k1, n1] = keys.get(a.id);
    const [g2, k2, n2] = keys.get(b.id);
    return g1 - g2 || k1 - k2 || n1.localeCompare(n2) || desc(a).localeCompare(desc(b)) || b.date.localeCompare(a.date);
  };
  const skipped = ui.skipped.map((id) => all.find((t) => t.id === id)).filter(Boolean);
  return [...all.filter((t) => !ui.skipped.includes(t.id)).sort(order), ...skipped];
}

// Checked ones, oldest first, in the order you reviewed them: what the back arrow walks through.
function reviewedOf(s) {
  const done = s.imports.filter((t) => !t.review);
  const rank = (t) => ui.history.indexOf(t.id);
  return done.sort((a, b) => rank(a) - rank(b));
}
const remember = (ids) => { ui.history = [...ui.history.filter((x) => !ids.includes(x)), ...ids]; };

export function reviewCount(s) { return s.imports.length; }

export function renderReview(s) {
  const all = toReview(s);
  // Edit on Check and upload opens that one transaction's card; otherwise the overview shows.
  if (!all.length && s.imports.length && !ui.listOpen && !s.imports.some((x) => x.id === ui.viewId)) {
    if (ui.backTo) requestAnimationFrame(() => setTimeout(showBackTo)); // after the page's own scroll
    return overviewView(s);
  }
  if (!s.imports.length) {
    ui.phase = null;
    ui.skipped = [];
    ui.viewId = null;
    return `
      <section class="card review-done">
        <span class="review-done-icon" aria-hidden="true">&#10003;</span>
        <h2>All caught up</h2>
        <p class="muted">Every imported transaction has been checked. New imports show up here.</p>
        <div class="btn-row"><a class="btn secondary" href="#/money/activity">See transactions</a></div>
        ${filesLink}
      </section>`;
  }
  // Forget choices for transactions that are no longer in Review.
  const ids = new Set(s.imports.map((x) => x.id));
  ui.skipped = ui.skipped.filter((x) => ids.has(x));
  if (ui.viewId && !ids.has(ui.viewId)) ui.viewId = null;
  const groups = groupsOf(s);
  if (!ui.phase) ui.phase = groups.length ? 'groups' : 'single';
  if (ui.phase === 'groups' && !groups.length) ui.phase = 'single';
  if (ui.phase === 'groups') ui.listOpen = false;
  const html = ui.phase === 'groups' ? groupsView(s, groups, all) : ui.listOpen ? reviewedView(s) : singleView(s, all, groups);
  saveUi();
  return html;
}

// Back on Check and upload, show the transaction you pressed Edit on.
function showBackTo() {
  const row = ui.backTo && document.querySelector(`[data-ov-id="${CSS.escape(ui.backTo)}"]`);
  if (!row) return;
  ui.backTo = null;
  saveUi();
  row.scrollIntoView({ block: 'center' });
}

const filesLink = '<button type="button" class="btn-link small" data-action="bank-files">Bank files: view, rescan or delete</button>';

function groupLinkId(g) {
  if (ui.groupLink[g.key] != null) return ui.groupLink[g.key];
  const cat = ui.picked[g.key] || g.suggested;
  const ids = new Set(g.list.filter((t) => t.category === cat).map(linkOf));
  return ids.size === 1 ? [...ids][0] : '';
}

// Confirm a group's transactions with a category and (for bills, subscriptions, debts) a link.
// Each payment gets the closest unpaid due date, in date order.
function confirmGroup(st, g, cat, linkId) {
  for (const t0 of [...g.list].sort((a, b) => a.date.localeCompare(b.date))) {
    const t = st.imports.find((x) => x.id === t0.id);
    if (!t) continue;
    Object.assign(t, { category: cat, review: false, splits: null });
    applyLink(st, t, cat, linkable(cat) ? linkId : '', null);
  }
}

function groupsView(s, groups, all) {
  const inGroups = groups.reduce((a, g) => a + g.list.length, 0);
  return `
    <section class="card">
      <div class="card-head">
        <div>
          <h2>Review by store</h2>
          <p class="muted small">${all.length} to review · ${groups.length} group${groups.length === 1 ? '' : 's'} of charges with exactly the same description. Set each group's category, then go one at a time through the rest.</p>
        </div>
      </div>
      <div class="group-list">
        ${groups.map((g) => {
          const mixed = Object.keys(g.counts).length > 1;
          return `
          <div class="group-row">
            <div class="group-top">
              <span class="group-name">
                <strong>${escapeHtml(g.name)}</strong>
                ${[...new Set(g.list.map((t) => t.raw).filter(Boolean))].map((r) => `<span class="raw-desc small">${escapeHtml(r)}</span>`).join('')}
                ${[...new Set(g.list.filter((t) => t.refDesc).map((t) => `${refLabel(t)}: ${t.refDesc}`))].map((r) => `<span class="raw-desc small">${escapeHtml(r)}</span>`).join('')}
                <span class="muted small block">${g.list.length} charges · ${money(g.total)}${mixed ? ` · mixed: ${Object.entries(g.counts).map(([c, n]) => `${n} ${escapeHtml(catName(s, c))}`).join(', ')}` : ''}</span>
              </span>
              ${g.unsure ? '<span class="chip warn">Check this</span>' : ''}
            </div>
            <div class="group-actions">
              <select data-group-cat="${escapeHtml(g.key)}" aria-label="Category for ${escapeHtml(g.name)}">${options(cats(s), ui.picked[g.key] || g.suggested)}<option value="__new">+ Add new category…</option></select>
              <button class="btn" type="button" data-action="confirm-group" data-key="${escapeHtml(g.key)}">Confirm</button>
            </div>
            ${linkable(ui.picked[g.key] || g.suggested) ? linkFields(s, g.list[0], ui.picked[g.key] || g.suggested, groupLinkId(g), null, `data-group-link="${escapeHtml(g.key)}"`, null) : ''}
            <details class="group-items" ${ui.openGroup === g.key ? 'open' : ''} data-group-key="${escapeHtml(g.key)}">
              <summary class="small">See ${g.list.length} charges</summary>
              <p class="muted small swipe-hint">Swipe a charge right if it doesn't belong here; it moves to one-at-a-time review.</p>
              ${g.list.map((t) => `
                <button type="button" class="entry-row swipe-row" data-action="review-one" data-swipe-out="${t.id}" data-id="${t.id}">
                  <span class="entry-main"><span class="entry-title">${escapeHtml(t.raw || t.payee)}</span>${refLine(t)}<span class="entry-sub muted">${dateLabel(t.date)} · ${escapeHtml(acctName(s, t.accountId))}</span></span>
                  <span class="entry-nums"><span class="amt">&minus;${money(t.amount)}</span></span>
                </button>`).join('')}
            </details>
          </div>`;
        }).join('')}
      </div>
      <div class="calc-actions">
        <button class="btn secondary" type="button" data-action="confirm-all-groups">Confirm all ${inGroups}</button>
        <button class="btn" type="button" data-action="review-single">Next: one at a time (${all.length - inGroups} left)</button>
      </div>
      ${filesLink}
    </section>`;
}

function currentLink(t, cat) {
  const L = ui.link[t.id];
  if (L) return L;
  return cat === t.category ? { linkId: linkOf(t), due: t.dueDates?.length ? t.dueDates : t.dueDate || null, month: t.rentMonth || null } : { linkId: '', due: null };
}

function singleView(s, all, groups) {
  const order = queueOf(s, all);
  // The arrows walk one line: what you've reviewed (in that order), then what's still to review.
  const line = [...reviewedOf(s), ...order];
  const t = (ui.viewId && s.imports.find((x) => x.id === ui.viewId)) || order[0];
  const at = line.findIndex((x) => x.id === t.id);
  const prev = at > 0 ? line[at - 1] : null;
  const next = at < line.length - 1 ? line[at + 1] : null;
  const done = s.imports.filter((x) => !x.review).length;
  const total = done + all.length;
  const suggested = t.type === 'income' && t.review ? suggestedSource(s, t) : t.source;
  const picked = ui.picked[t.id] ?? (t.type === 'expense' ? t.category : suggested);
  return `
    <section class="card review-card">
      <div class="review-progress">
        <span class="muted small">To review</span>
        <button type="button" class="btn secondary small-btn" data-action="reviewed-list">Reviewed (${s.imports.length - all.length})</button>
        <span class="muted small">${all.length} left</span>
      </div>
      ${progressBar(total ? done / total : 0)}
      <div class="review-main">
        <span class="review-payee">${escapeHtml(t.payee || 'No description')}</span>
        <span class="review-amt ${t.type === 'income' ? 'in' : ''}">${t.type === 'income' ? '+' : '&minus;'}${money(t.amount)}</span>
        <span class="muted small">${t.type === 'income' ? 'Deposit' : 'Withdrawal'} · ${dateLabel(t.date)} · ${escapeHtml(acctName(s, t.accountId))}</span>
        ${rawLine(t)}
        ${isUnsure(t) && t.type === 'expense' && !linkLabel(s, t) ? `<span class="chip warn">Check this${t.guess === 'none' ? ': no match found' : ': best guess'}</span>` : ''}
        ${linkLabel(s, t) && isUnsure(t) ? `<span class="chip warn">Check this: ${linkLabel(s, t)}</span>` : ''}
        ${t.splits ? `<span class="chip neutral">${splitLabel(s, t)}</span>` : ''}
        ${t.review ? '' : '<span class="chip neutral">Already checked</span>'}
      </div>
      ${t.type === 'expense' ? `
        <div class="muted small" style="margin-bottom:6px">Category</div>
        ${categoryList(s, t, picked)}
        ${isPaybackCategory(s, picked) && !t.splits ? refundPickerHtml(s, { selectedId: ui.refundOf[t.id] ?? t.paybackOf ?? '', excludeId: t.id, mode: 'review', ownerId: t.id, kind: 'payback', amount: t.amount }) : ''}` : isSplitIncome(t) ? '' : `
        ${t.review && suggested ? `<div class="cat-suggest"><span class="muted small">Pre-selected</span>
          <button type="button" class="cat-pill${picked === suggested ? ' active' : ''}" data-action="pick-suggested" data-id="${t.id}">${escapeHtml(sourceName(s, suggested))}</button></div>` : ''}
        <label class="field">Income source
          <select data-pick-src="${t.id}"><option value="">Choose…</option>${options(s.incomeSources, picked)}<option value="__new">+ Add new income source…</option></select>
        </label>
        ${isRefundSource(s, picked) ? refundPickerHtml(s, { selectedId: ui.refundOf[t.id] ?? t.refundOf ?? '', excludeId: t.id, mode: 'review', ownerId: t.id, amount: t.amount }) : ''}`}
      <div class="review-buttons">
        <button class="btn secondary" type="button" data-action="edit-review" data-id="${t.id}">Edit</button>
        <button class="btn secondary" type="button" data-action="split" data-id="${t.id}">Split</button>
        ${all.length ? `<button class="btn secondary" type="button" data-action="skip" data-id="${t.id}">Skip</button>` : ''}
        <button class="btn review-ok" type="button" data-action="looks-right" data-id="${t.id}">Looks right</button>
      </div>
      ${alwaysBox(s, t, picked)}
      <div class="review-nav">
        <button type="button" class="btn secondary" data-action="nav-to" data-id="${prev ? prev.id : ''}" aria-label="Previous transaction" ${prev ? '' : 'disabled'}>&#8592;</button>
        <span class="muted small">${at + 1} of ${line.length}</span>
        <button type="button" class="btn secondary" data-action="nav-to" data-id="${next ? next.id : ''}" aria-label="Next transaction" ${next ? '' : 'disabled'}>&#8594;</button>
      </div>
      ${t.review ? '' : `<button type="button" class="btn" data-action="reviewed-close">Back to ${all.length ? 'where I left off' : 'Check and upload'}</button>`}
      ${groups.length ? '<button type="button" class="btn-link small" data-action="review-groups">Back to stores</button>' : ''}
      ${filesLink}
    </section>`;
}

// ---------- Reviewed so far: checked and waiting to be uploaded ----------
const LIST_SORTS = [['date', 'Date'], ['name', 'A\u2013Z'], ['category', 'Category'], ['type', 'Deposit / Withdrawal']];
const groupName = (s, t) => (t.splits ? 'Split' : t.type === 'income' ? (t.source ? sourceName(s, t.source) : 'No source') : catName(s, t.category));

// Both lists (Reviewed, and Check and upload) sort and search the same way.
function sortedBy(s, list, sort) {
  const byDate = (a, b) => b.date.localeCompare(a.date);
  const byName = (a, b) => (a.payee || '').localeCompare(b.payee || '') || byDate(a, b);
  const order = {
    date: byDate,
    name: byName,
    category: (a, b) => groupName(s, a).localeCompare(groupName(s, b)) || byDate(a, b),
    type: (a, b) => (a.type === 'income') - (b.type === 'income') || byDate(a, b),
  }[sort] || byDate;
  return [...list].sort(order);
}
const hayOf = (s, t) => [t.payee, t.raw, t.note, groupName(s, t), t.splits ? splitLabel(s, t) : '', dateLabel(t.date), t.amount.toFixed(2), t.type === 'income' ? 'deposit' : 'withdrawal'].join(' ').toLowerCase();
const wordsOf = (text) => text.trim().toLowerCase().split(/\s+/).filter(Boolean);
const searchBox = (attr, label, value) => `<input type="search" ${attr} placeholder="${label}" autocomplete="off" aria-label="${label}" value="${escapeHtml(value)}">`;
const sortButtons = (action, current) => `
      <div class="segmented full reviewed-sorts" role="group" aria-label="Sort by">
        ${LIST_SORTS.map(([id, label]) => `<button type="button" class="seg${current === id ? ' active' : ''}" aria-pressed="${current === id}" data-action="${action}" data-sort="${id}">${label}</button>`).join('')}
      </div>`;

function reviewedView(s) {
  const list = sortedBy(s, s.imports.filter((t) => !t.review), ui.listSort);
  const words = wordsOf(ui.listSearch);
  const back = `<button type="button" class="btn" data-action="reviewed-close">Back to ${s.imports.some((t) => t.review) ? 'where I left off' : 'Check and upload'}</button>`;
  return `
    <section class="card">
      ${searchBox('data-reviewed-search', 'Search reviewed transactions', ui.listSearch)}
      <div class="card-head"><h2>Reviewed (${list.length})</h2>${back}</div>
      ${sortButtons('reviewed-sort', ui.listSort)}
      <div class="reviewed-list">
        ${list.map((t) => {
          const h = hayOf(s, t);
          return `
          <button type="button" class="entry-row" data-action="reviewed-open" data-id="${t.id}" data-hay="${escapeHtml(h)}" ${words.every((w) => h.includes(w)) ? '' : 'hidden'}>
            <span class="entry-main"><span class="entry-title">${escapeHtml(t.payee || 'No description')}</span><span class="entry-sub muted">${dateLabel(t.date)} · ${escapeHtml(groupName(s, t))}</span></span>
            <span class="entry-nums"><span class="amt ${t.type === 'income' ? 'in' : ''}">${t.type === 'income' ? '+' : '&minus;'}${money(t.amount)}</span></span>
          </button>`;
        }).join('') || '<p class="muted">Nothing reviewed yet.</p>'}
      </div>
    </section>`;
}

if (typeof document !== 'undefined') {
  document.addEventListener('input', (e) => {
    const input = e.target.closest?.('[data-reviewed-search], [data-ov-search]');
    if (!input) return;
    const overview = input.hasAttribute('data-ov-search');
    ui[overview ? 'ovSearch' : 'listSearch'] = input.value;
    const words = wordsOf(input.value);
    for (const row of document.querySelectorAll(`${overview ? '.ov-list' : '.reviewed-list'} [data-hay]`)) row.hidden = !words.every((w) => row.dataset.hay.includes(w));
  });
}

// ---------- Overview: everything checked, ready to upload ----------
function overviewView(s) {
  const list = sortedBy(s, s.imports, ui.ovSort);
  const words = wordsOf(ui.ovSearch);
  const out = round2(list.filter((t) => t.type === 'expense').reduce((a, t) => a + t.amount, 0));
  const inn = round2(list.filter((t) => t.type === 'income').reduce((a, t) => a + t.amount, 0));
  return `
    <section class="card">
      ${searchBox('data-ov-search', 'Search these transactions', ui.ovSearch)}
      <div class="card-head">
        <div>
          <h2>Check and upload</h2>
          <p class="muted small">${list.length} transaction${list.length === 1 ? '' : 's'} reviewed · ${money(out)} out · ${money(inn)} in. Change anything below, then upload them. Until then they don't count in your budgets or balances.</p>
        </div>
      </div>
      ${sortButtons('ov-sort', ui.ovSort)}
      <div class="ov-list">
        ${list.map((t) => {
          const h = hayOf(s, t);
          return `
          <div class="ov-row" data-ov-id="${t.id}" data-hay="${escapeHtml(h)}" ${words.every((w) => h.includes(w)) ? '' : 'hidden'}>
            <div class="ov-top">
              <span class="ov-name">
                <strong>${escapeHtml(t.payee || 'No description')}</strong>
                <span class="muted small block">${dateLabel(t.date)} · ${t.type === 'income' ? 'Deposit' : 'Withdrawal'} · ${escapeHtml(acctName(s, t.accountId))}</span>
                ${rawLine(t)}
              </span>
              <span class="amt ${t.type === 'income' ? 'in' : ''}">${t.type === 'income' ? '+' : '&minus;'}${money(t.amount)}</span>
            </div>
            <div class="ov-actions">
              ${t.type === 'expense'
                ? (t.splits ? `<span class="chip neutral">${splitLabel(s, t)}</span>`
                  : `<select data-ov-cat="${t.id}" aria-label="Category for ${escapeHtml(t.payee)}">${options(cats(s), t.category || 'other')}</select>`)
                : isSplitIncome(t) ? `<span class="chip neutral">${splitLabel(s, t)}</span><button class="btn secondary" type="button" data-action="split" data-id="${t.id}">Split</button>` : `<select data-ov-src="${t.id}" aria-label="Income source for ${escapeHtml(t.payee)}"><option value="">Income source…</option>${options(s.incomeSources, t.source)}<option value="__new">+ Add new income source…</option></select>`}
              <button class="btn secondary" type="button" data-action="ov-edit" data-id="${t.id}">Edit</button>
            </div>
            ${t.type === 'expense' && !t.splits && linkable(t.category) ? `<div class="ov-link">${linkFields(s, t, t.category, linkOf(t), t.dueDates?.length ? t.dueDates : t.dueDate, `data-ov-link="${t.id}"`, `data-ov-due="${t.id}"`)}</div>` : ''}
          </div>`;
        }).join('')}
      </div>
      <div class="calc-actions">
        <button class="btn secondary" type="button" data-action="review-again">Review again</button>
        <button class="btn" type="button" data-action="upload-all">Upload all ${list.length} transaction${list.length === 1 ? '' : 's'}</button>
      </div>
      ${filesLink}
    </section>`;
}

// ---------- Which bill, subscription or debt ----------
const LINK_LABEL = { bills: 'Which bill?', subscriptions: 'Which subscription?', debt: 'Which debt?' };
const NONE_LABEL = { bills: 'No bills set up yet (Bills › Manage)', subscriptions: 'No subscriptions set up yet (Bills › Manage)', debt: 'No debts set up yet' };
const ordinalDay = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;

// attr: data attribute name for the bill select; dueAttr for the due date select (null = none).
function linkFields(s, t, cat, linkId, due, attr, dueAttr) {
  const opts = linkOptions(s, cat, t);
  const item = LINK_KINDS[cat] !== 'debt' && linkId ? s.recurring.find((r) => r.id === linkId) : null;
  const dates = item && dueAttr ? dueDates(s, linkId, t) : [];
  const chosen = dueSet(due, item ? bestDueDate(s, linkId, t) : null);
  return `
    ${item ? runningSummary(s, linkId, t.amount, t.id, t.rentMonth) : ''}
    ${item && attr.startsWith('data-ov-link') ? rentMonthSelect(s, linkId, t.id, t.rentMonth, `data-ov-month="${t.id}"`) : ''}
    <label class="field link-field">${LINK_LABEL[cat]}
      <select ${attr} data-link-cat="${cat}" data-tx="${t.id}"><option value="">${opts.length ? 'Choose…' : NONE_LABEL[cat].replace(/ \(.*\)$/, '')}</option>${opts.map((o) => `<option value="${o.id}" ${o.id === linkId ? 'selected' : ''}>${escapeHtml(o.name)}${o.card ? ' (card)' : ''}</option>`).join('')}<option value="__new">+ Add a new ${LINK_KINDS[cat]}…</option></select>
    </label>
    ${dates.length ? dueChecks(s, t, item, dates, chosen, dueAttr) : ''}`;
}

// The description exactly as the bank file had it.
// The description exactly as the bank file has it, and one another file filled in (cross-referencing).
const refLine = (t) => (t.refDesc ? `<span class="raw-desc small">${escapeHtml(refLabel(t))}: ${escapeHtml(t.refDesc)}</span>` : '');
const rawLine = (t) => `${t.raw ? `<span class="raw-desc small">${escapeHtml(t.raw)}</span>` : ''}${refLine(t)}${t.refDesc && t.refCheck && t.review ? '<span class="chip warn">Check this match</span>' : ''}`;

// Due dates as tick boxes: tick more than one when a single payment covers several (like two weeks of rent).
const dueSet = (due, fallback) => new Set(Array.isArray(due) ? due : due ? [due] : fallback ? [fallback] : []);
function dueChecks(s, t, item, dates, chosen, attr) {
  const n = chosen.size;
  const each = n ? round2(t.amount / n) : t.amount;
  return `
    <div class="field link-field" data-due-list>
      <span>Due dates this pays</span>
      ${dates.map((d) => `<label class="check"><input type="checkbox" ${attr} value="${d.key}" ${chosen.has(d.key) ? 'checked' : ''}> ${shortDate(d.date)} · ${d.paid ? 'already paid' : d.before ? `${money(d.before)} of ${money(item.amount)} paid` : 'unpaid'}</label>`).join('')}
    </div>
    ${n > 1 ? `<p class="muted small">${money(t.amount)} counts as ${money(each)} toward each of these ${n} dates.</p>` : ''}
    ${each < (Number(item.amount) || 0) - 0.005 ? `<p class="muted small">${money(each)} is less than the ${money(item.amount)} bill, so it stays unpaid until the rest is paid.</p>` : ''}`;
}

// The due date choice for a picked bill or subscription.
function dueBlock(s, t, linkId, due, dueAttr, month) {
  const item = s.recurring.find((r) => r.id === linkId);
  const dates = item ? dueDates(s, linkId, t) : [];
  if (!dates.length) return runningSummary(s, linkId, t.amount, t.id, month);
  return dueChecks(s, t, item, dates, dueSet(due, bestDueDate(s, linkId, t)), dueAttr);
}

// Categories as a list. Bills, Subscriptions and Debt payments have an arrow and open to
// show your bills, subscriptions or debts underneath.
function categoryList(s, t, picked) {
  const on = (id) => id === picked && !t.splits;
  const L = currentLink(t, picked);
  // The app's pre-selected choice as a bubble above the list (tap to go back to it).
  const sugLink = linkable(t.category) ? linkOf(t) : '';
  const sugName = sugLink ? linkOptions(s, t.category, t).find((o) => o.id === sugLink)?.name : '';
  const sugOn = !t.splits && picked === t.category && (!linkable(t.category) || L.linkId === sugLink);
  const bubble = t.guess !== 'none' && !t.splits ? `
    <div class="cat-suggest">
      <span class="muted small">Pre-selected</span>
      <button type="button" class="cat-pill${sugOn ? ' active' : ''}" data-action="pick-suggested" data-id="${t.id}">${escapeHtml(catName(s, t.category))}${sugName ? `: ${escapeHtml(sugName)}` : ''}</button>
    </div>` : '';
  return `${bubble}
    <div class="cat-list" role="radiogroup" aria-label="Category">
      ${cats(s).map((c) => {
        const opens = linkable(c.id);
        const open = opens && on(c.id);
        const row = `<button type="button" class="cat-row${on(c.id) ? ' active' : ''}" role="radio" aria-checked="${on(c.id)}" ${opens ? `aria-expanded="${open}"` : ''} data-action="pick-cat" data-id="${t.id}" data-cat="${c.id}">
            <span class="cat-dot" aria-hidden="true"></span><span class="cat-name">${escapeHtml(c.name)}</span>${opens ? `<span class="cat-arrow" aria-hidden="true">${open ? '&#9662;' : '&#9656;'}</span>` : ''}
          </button>`;
        if (!open) return row;
        const opts = linkOptions(s, c.id, t);
        return `${row}
          <div class="cat-sub" role="radiogroup" aria-label="${LINK_LABEL[c.id]}">
            ${!opts.length && c.id === 'debt' ? `<p class="muted small">${NONE_LABEL[c.id]}</p>` : ''}
            ${opts.map((o) => {
              const month = o.id === L.linkId && c.id !== 'debt' ? rentMonthSelect(s, o.id, t.id, L.month, `data-rent-month="${t.id}"`) : '';
              return `${month ? '<div class="rent-row">' : ''}
              <button type="button" class="cat-row sub${o.id === L.linkId ? ' active' : ''}" role="radio" aria-checked="${o.id === L.linkId}" data-action="pick-link" data-id="${t.id}" data-link-id="${o.id}">
                <span class="cat-dot" aria-hidden="true"></span><span class="cat-name">${escapeHtml(o.name)}${o.card ? ' <span class="muted small">card</span>' : ''}</span>
              </button>${month ? `${month}</div>` : ''}
              ${o.id === L.linkId && c.id !== 'debt' ? dueBlock(s, t, o.id, L.due, `data-due="${t.id}"`, L.month) : ''}`;
            }).join('')}
            ${c.id !== 'debt' && t.payee && !opts.some((o) => o.name.trim().toLowerCase() === t.payee.trim().toLowerCase()) ? `
              <button type="button" class="cat-row sub add" data-action="add-sub" data-id="${t.id}" data-cat="${c.id}">
                <span class="cat-plus" aria-hidden="true">+</span><span class="cat-name">Add ${escapeHtml(t.payee)} as a ${LINK_KINDS[c.id]} <span class="muted small">(${money(t.amount)} monthly, on the ${ordinalDay(parseDate(t.date).getDate())})</span></span>
              </button>` : ''}
            <button type="button" class="cat-row sub add" data-action="new-sub" data-id="${t.id}" data-cat="${c.id}">
              <span class="cat-plus" aria-hidden="true">+</span><span class="cat-name">Add ${c.id === 'debt' ? 'a new debt' : `${opts.length ? 'a different' : 'a new'} ${LINK_KINDS[c.id]}`}…</span>
            </button>
          </div>`;
      }).join('')}
      <button type="button" class="cat-row add" data-action="add-category" data-id="${t.id}">
        <span class="cat-plus" aria-hidden="true">+</span><span class="cat-name">Add new category…</span>
      </button>
    </div>`;
}

// A short line saying what a payment is linked to.
function linkLabel(s, t) {
  if (t.recurringId) {
    const r = s.recurring.find((x) => x.id === t.recurringId);
    return r ? `Pays ${escapeHtml(r.name)}${t.dueDate ? ` (due ${(t.dueDates?.length ? t.dueDates : [t.dueDate]).map(dateLabel).join(', ')})` : ''}` : '';
  }
  if (t.cardId) return `Card payment to ${escapeHtml(acctName(s, t.cardId))}`;
  if (t.debtId) return `Pays down ${escapeHtml(s.debts.find((d) => d.id === t.debtId)?.name || 'debt')}`;
  return '';
}

const progressBar = (p) => `<span class="progress ok"><span style="width:${Math.round(p * 100)}%"></span></span>`;

// ---------- Actions (called from the Money page's click handler) ----------
export function reviewClick(store, btn) {
  const s = store.state;
  const id = btn.dataset.id;
  switch (btn.dataset.action) {
    case 'change-refund':
      ui.refundOf[id] = '';
      return true;
    case 'pick-refund':
      ui.refundOf[id] = btn.dataset.expense;
      return true;
    case 'nav-to': if (id) ui.viewId = id; return true;
    case 'reviewed-list': Object.assign(ui, { listOpen: true, listSort: 'date', listSearch: '' }); scrollNext = true; return true;
    case 'reviewed-sort': ui.listSort = btn.dataset.sort; return true;
    case 'reviewed-open': Object.assign(ui, { listOpen: false, viewId: id }); scrollNext = true; return true;
    // From the list you return to the card you were on; from an old card, to the next one still to review.
    case 'reviewed-close':
      if (!ui.listOpen || !s.imports.some((t) => t.review)) ui.viewId = null;
      ui.listOpen = false;
      scrollNext = true;
      return true;
    case 'review-single': ui.phase = 'single'; return true;
    case 'review-groups': ui.phase = 'groups'; return true;
    case 'confirm-group': {
      const g = groupsOf(s).find((x) => x.key === btn.dataset.key);
      const cat = btn.closest('.group-row').querySelector('select').value;
      const linkId = groupLinkId(g);
      remember([...g.list].sort((a, b) => a.date.localeCompare(b.date)).map((t) => t.id));
      store.update((st) => confirmGroup(st, g, cat, linkId));
      for (const t of g.list) delete ui.picked[t.id];
      delete ui.picked[g.key];
      delete ui.groupLink[g.key];
      if (cat !== g.suggested || g.unsure) askRule(store, g.name, cat, undefined, { raw: g.key, bill: billName(s, linkId) });
      return false;
    }
    case 'confirm-all-groups': {
      const groups = groupsOf(s);
      const changed = [];
      for (const g of groups) remember([...g.list].sort((a, b) => a.date.localeCompare(b.date)).map((t) => t.id));
      store.update((st) => {
        for (const g of groups) {
          const sel = document.querySelector(`[data-group-cat="${CSS.escape(g.key)}"]`);
          const cat = sel?.value || g.suggested;
          confirmGroup(st, g, cat, ui.picked[g.key] === cat || g.suggested === cat ? groupLinkId(g) : '');
          if (cat !== g.suggested || g.unsure) changed.push([g.name, cat, g.key, billName(st, groupLinkId(g))]);
        }
      });
      toast(`Confirmed ${groups.reduce((a, g) => a + g.list.length, 0)} transactions`);
      ui.phase = 'single';
      askRules(store, changed);
      return false;
    }
    case 'swipe-out': {
      const t = s.imports.find((x) => x.id === id);
      if (!t) return true;
      const g = groupsOf(s).find((x) => x.list.includes(t));
      ui.openGroup = g && g.list.length > 2 ? g.key : null;
      store.update((st) => { const x = st.imports.find((y) => y.id === id); if (x) x.ungrouped = true; });
      if (g) askKeepOut(store, t, g);
      return true;
    }
    case 'review-one': {
      ui.phase = 'single';
      ui.viewId = id;
      return true;
    }
    case 'pick-cat':
      if (ui.picked[id] !== btn.dataset.cat) delete ui.link[id];
      ui.picked[id] = btn.dataset.cat;
      return true;
    case 'pick-link': ui.link[id] = { linkId: btn.dataset.linkId, due: null }; return true;
    case 'pick-suggested': delete ui.picked[id]; delete ui.link[id]; return true;
    case 'add-category': {
      openFixer('category', store, null, { onSaved: (cid) => { ui.picked[id] = cid; delete ui.link[id]; store.update(() => {}); } });
      return false;
    }
    case 'new-sub': {
      const t = s.imports.find((x) => x.id === id);
      const cat = btn.dataset.cat;
      const pick = (rid) => { ui.picked[id] = cat; ui.link[id] = { linkId: rid, due: null }; store.update(() => {}); };
      if (cat === 'debt') openFixer('debt', store, null, { onSaved: pick });
      else openFixer('recurring', store, null, { kind: LINK_KINDS[cat], amount: t.amount, accountId: t.accountId, dueDay: parseDate(t.date).getDate() }, { onSaved: pick });
      return false;
    }
    case 'add-sub': {
      const t = s.imports.find((x) => x.id === id);
      const cat = btn.dataset.cat;
      const rec = recurringFromPayment(t, cat, uid());
      ui.picked[id] = cat;
      ui.link[id] = { linkId: rec.id, due: t.date };
      store.update((st) => st.recurring.push(rec));
      toast(`Added ${rec.name} as a monthly ${rec.kind}. Change its details in Bills › Manage.`);
      return false;
    }
    case 'skip':
      ui.skipped = [...ui.skipped.filter((x) => x !== id), id];
      ui.viewId = null;
      scrollNext = true;
      return true;
    case 'looks-right': {
      const t = s.imports.find((x) => x.id === id);
      if (t.type === 'income') {
        if (isSplitIncome(t)) { scrollNext = true; confirm(store, [id], {}); return false; }
        const source = ui.picked[id] ?? (t.review ? suggestedSource(s, t) : t.source);
        scrollNext = true;
        confirm(store, [id], { source, refundOf: isRefundSource(s, source) ? (ui.refundOf[id] ?? t.refundOf ?? null) || null : null });
        return false;
      }
      const cat = ui.picked[id] ?? t.category;
      const L = currentLink(t, cat);
      if (linkable(cat) && !t.splits && !L.linkId && linkOptions(s, cat, t).length) {
        toast(`Choose ${LINK_LABEL[cat].replace('Which ', 'which ').replace('?', '')} this paid`);
        return false;
      }
      // The tick box under the button, read before confirming clears it.
      const offer = ui.always[id] && !t.splits ? ruleOffer(s, t.payee, cat, { raw: t.raw, name: renamedFrom(s, t) ? t.payee : '', bill: billName(s, L.linkId) }) : null;
      const fixPast = !!ui.alwaysPast[id];
      scrollNext = true;
      const linkTo = ui.refundOf[id];
      const repicked = ui.picked[id] != null;
      confirm(store, [id], t.splits && !repicked ? {} : { category: cat, splits: repicked ? null : t.splits });
      store.update((st) => { const x = st.imports.find((y) => y.id === id); if (x) x.paybackOf = !x.splits && isPaybackCategory(st, x.category) ? (linkTo ?? x.paybackOf ?? null) || null : null; });
      if (!t.splits || repicked) {
        store.update((st) => { const x = st.imports.find((y) => y.id === id); if (x) { applyLink(st, x, cat, L.linkId, L.due); x.rentMonth = L.month || null; } });
      }
      delete ui.link[id];
      if (offer) saveRule(store, offer, fixPast);
      return false;
    }
    case 'ov-sort': ui.ovSort = btn.dataset.sort; return true;
    case 'ov-edit':
      Object.assign(ui, { phase: 'single', viewId: id, backTo: id, listOpen: false });
      scrollNext = true;
      return true;
    case 'edit-review': {
      openEdit(store, s.imports.find((x) => x.id === id));
      return false;
    }
    case 'upload-all': {
      const n = s.imports.length;
      Object.assign(ui, { history: [], skipped: [], viewId: null, ovSearch: '' });
      store.update((st) => {
        for (const t of st.imports) st.transactions.push(finalizeLinked(t));
        st.imports = [];
      });
      ui.phase = null;
      toast(`Uploaded ${n} transaction${n === 1 ? '' : 's'}. They now count in your budgets and balances.`);
      return false;
    }
    case 'review-again': {
      Object.assign(ui, { history: [], skipped: [], viewId: null, ovSearch: '' });
      store.update((st) => { for (const t of st.imports) t.review = true; });
      ui.phase = null;
      return false;
    }
    case 'split': {
      const t = s.imports.find((x) => x.id === id);
      openSplit(store, t, { collection: 'imports', onSaved: () => { delete ui.picked[id]; } });
      return false;
    }
    default: return null;
  }
}

export function reviewChange(store, el) {
  if (el.dataset.always) { ui.always[el.dataset.always] = el.checked; return true; }
  if (el.dataset.rentMonth) {
    const t = store.state.imports.find((x) => x.id === el.dataset.rentMonth);
    if (t) ui.link[t.id] = { ...currentLink(t, ui.picked[t.id] ?? t.category), month: el.value };
    return true;
  }
  if (el.dataset.ovMonth) {
    store.update((st) => { const t = st.imports.find((x) => x.id === el.dataset.ovMonth); if (t) t.rentMonth = el.value; });
    return false;
  }
  if (el.dataset.alwaysPast) { ui.alwaysPast[el.dataset.alwaysPast] = el.checked; return true; }
  if (el.dataset.link) { ui.link[el.dataset.link] = { linkId: el.value, due: null }; return true; }
  if (el.dataset.due) {
    const ticked = [...el.closest('[data-due-list]').querySelectorAll('input:checked')].map((i) => i.value).sort();
    // Keep the bill that's selected (it may only be pre-selected), or its date list would close.
    const t = store.state.imports.find((x) => x.id === el.dataset.due);
    if (t) ui.link[t.id] = { ...currentLink(t, ui.picked[t.id] ?? t.category), due: ticked.length ? ticked : [el.value] };
    return true;
  }
  // "+ Add a new bill / subscription / debt…" in a dropdown: open its form, then pick what was added.
  if ((el.dataset.groupLink || el.dataset.ovLink) && el.value === '__new') {
    const cat = el.dataset.linkCat;
    const t = store.state.imports.find((x) => x.id === el.dataset.tx);
    const pick = (rid) => {
      if (el.dataset.groupLink) { ui.groupLink[el.dataset.groupLink] = rid; store.update(() => {}); return; }
      store.update((st) => { const x = st.imports.find((y) => y.id === el.dataset.ovLink); if (x) applyLink(st, x, cat, rid, null); });
    };
    if (cat === 'debt') openFixer('debt', store, null, { onSaved: pick });
    else openFixer('recurring', store, null, { kind: LINK_KINDS[cat], name: t?.payee || '', amount: t?.amount || '', accountId: t?.accountId, dueDay: t ? parseDate(t.date).getDate() : 1 }, { onSaved: pick });
    return true; // back to the current choice until the new one is saved
  }
  if (el.dataset.groupLink) { ui.groupLink[el.dataset.groupLink] = el.value; return true; }
  if (el.dataset.ovLink || el.dataset.ovDue) {
    const id = el.dataset.ovLink || el.dataset.ovDue;
    store.update((st) => {
      const t = st.imports.find((x) => x.id === id);
      if (!t) return;
      if (el.dataset.ovLink) applyLink(st, t, t.category, el.value, null);
      else {
        const ticked = [...el.closest('[data-due-list]').querySelectorAll('input:checked')].map((i) => i.value).sort();
        applyLink(st, t, t.category, linkOf(t), ticked.length ? ticked : el.value);
      }
    });
    return false;
  }
  if (el.dataset.ovCat) {
    store.update((st) => {
      const t = st.imports.find((x) => x.id === el.dataset.ovCat);
      if (!t) return;
      Object.assign(t, { category: el.value, splits: null });
      applyLink(st, t, el.value, '', null);
    });
    return false;
  }
  if (el.dataset.ovSrc && el.value !== '__new') {
    store.update((st) => { const t = st.imports.find((x) => x.id === el.dataset.ovSrc); if (t) t.source = el.value || null; });
    return false;
  }
  if ((el.dataset.pickSrc || el.dataset.ovSrc) && el.value === '__new') {
    const id = el.dataset.pickSrc || el.dataset.ovSrc;
    const overview = !!el.dataset.ovSrc;
    openFixer('source', store, null, {
      onSaved: (sid) => {
        if (overview) store.update((st) => { const t = st.imports.find((x) => x.id === id); if (t) t.source = sid; });
        else { ui.picked[id] = sid; store.update(() => {}); }
      },
    });
    return true; // back to the current choice until the new one is saved
  }
  if (el.dataset.pickSrc) { ui.picked[el.dataset.pickSrc] = el.value || null; return true; }
  if (el.dataset.groupCat) {
    const key = el.dataset.groupCat;
    if (el.value === '__new') {
      openFixer('category', store, null, { onSaved: (cid) => { ui.picked[key] = cid; delete ui.groupLink[key]; store.update(() => {}); } });
      return true; // back to the current choice until the new one is saved
    }
    ui.picked[key] = el.value;
    delete ui.groupLink[key];
    return true;
  }
  return null;
}

function confirm(store, ids, patch) {
  // Update where you are first: saving redraws the screen right away.
  for (const id of ids) { delete ui.picked[id]; delete ui.refundOf[id]; delete ui.always[id]; delete ui.alwaysPast[id]; }
  ui.skipped = ui.skipped.filter((x) => !ids.includes(x));
  remember(ids);
  ui.viewId = null;
  store.update((st) => {
    for (const id of ids) {
      const t = st.imports.find((x) => x.id === id);
      if (t) Object.assign(t, patch, { review: false });
    }
  });
}

// Open one imported transaction on the one-at-a-time card (used by "Review last action").
export function showInReview(id) {
  Object.assign(ui, { phase: 'single', viewId: id, listOpen: false });
  saveUi();
  scrollNext = true;
  if (location.hash === '#/money/review') window.dispatchEvent(new Event('hashchange'));
  else location.hash = '#/money/review';
}

// ---------- "Always file this here?" ----------
// Never offered as an "always file under" rule: Amazon (it sells everything) and rent. "rent" must be its
// own word, so "Parent" or "Current" don't count. A payment linked to your Rent bill counts too.
const neverAlways = (...texts) => /amazon|\brent\b/i.test(texts.filter(Boolean).join(' '));
const billName = (s, id) => s.recurring.find((r) => r.id === id)?.name || '';
function askRules(store, list) {
  if (!list.length) return;
  const [[name, cat, raw, bill], ...rest] = list;
  askRule(store, name, cat, () => askRules(store, rest), { raw, bill });
}

// After a swipe: keep this description out of the group next time too?
function askKeepOut(store, t, g) {
  openDialog({
    title: 'Moved to one-at-a-time review',
    submitLabel: 'Remember',
    cancelLabel: 'Just this time',
    body: `<p>Keep <strong>${escapeHtml(descOf(t))}</strong> out of the <strong>${escapeHtml(g.name)}</strong> group on future imports too?</p>`,
    onSubmit() {
      store.sameAction();
      store.update((st) => {
        st.noGroup = st.noGroup || [];
        if (!st.noGroup.some((r) => r.key === g.key && r.raw === descOf(t))) st.noGroup.push({ key: g.key, raw: descOf(t) });
      });
      toast('Remembered');
      return undefined;
    },
  });
}

// Swipe right on a charge in a store group (Review by store) to take it out of the group.
let swipe = null;
let swallowClickUntil = 0;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => {
    const row = e.target.closest?.('[data-swipe-out]');
    swipe = row ? { row, id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, active: false } : null;
  });
  document.addEventListener('pointermove', (e) => {
    if (!swipe || e.pointerId !== swipe.id) return;
    const dx = e.clientX - swipe.x;
    const dy = e.clientY - swipe.y;
    if (!swipe.active) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { swipe = null; return; } // scrolling
      if (dx > 10 && dx > Math.abs(dy)) { swipe.active = true; swipe.row.classList.add('swiping'); }
    }
    if (swipe.active) {
      swipe.dx = Math.max(0, dx);
      swipe.row.style.transform = `translateX(${swipe.dx}px)`;
      swipe.row.classList.toggle('swipe-ready', swipe.dx > swipe.row.offsetWidth * 0.35);
    }
  });
  const end = (e) => {
    if (!swipe || e.pointerId !== swipe.id) return;
    const { row, active, dx } = swipe;
    swipe = null;
    if (!active) return;
    swallowClickUntil = Date.now() + 500;
    row.classList.remove('swiping', 'swipe-ready');
    if (e.type === 'pointerup' && dx > row.offsetWidth * 0.35) {
      row.style.transform = 'translateX(110%)';
      setTimeout(() => { row.dataset.action = 'swipe-out'; row.click(); }, 150);
    } else row.style.transform = '';
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  // The tap that ends a swipe isn't a tap on the row.
  document.addEventListener('click', (e) => {
    if (e.isTrusted && Date.now() < swallowClickUntil && e.target.closest?.('[data-swipe-out]')) { e.preventDefault(); e.stopPropagation(); }
  }, true);
}

// Did you change this transaction's name from what the bank text gives?
const renamedFrom = (s, t) => !!t.raw && !!t.payee && t.payee.trim().toLowerCase() !== String(renamedPayee(s, cleanPayee(t.raw))).trim().toLowerCase();

// What an "always file this here" rule would do, or null when there's nothing to offer.
function ruleOffer(s, payee, category, opts = {}) {
  const name = (opts.name || '').trim();
  if (neverAlways(payee, name, opts.raw, opts.bill)) return null;
  const from = opts.raw && name ? cleanPayee(opts.raw) : payee;
  const key = storeKey(from);
  const existing = ruleFor(s, from);
  if (!key || (existing && existing.category === category && (!name || existing.name === name))) return null;
  const others = s.transactions.filter((t) => t.type === 'expense' && !t.review && !t.splits && storeKey(t.payee) === key && t.category !== category);
  return { key, category, name, existing, others, label: key.replace(/\b[a-z]/g, (c) => c.toUpperCase()) };
}

function saveRule(store, offer, fixPast) {
  const { key, category, name, label, others } = offer;
  store.update((st) => {
    st.categoryRules = (st.categoryRules || []).filter((r) => r.match.toLowerCase() !== key);
    st.categoryRules.push({ id: uid(), match: key, category, ...(name ? { name } : {}), createdAt: new Date().toISOString() });
    if (fixPast) for (const o of others) { const t = st.transactions.find((x) => x.id === o.id); if (t) t.category = category; }
  });
  toast(`Rule saved: ${label} → ${catName(store.state, category)}`);
}

// The tick box under "Looks right" on the one-at-a-time card.
function alwaysBox(s, t, picked) {
  if (t.type !== 'expense' || t.splits || !picked) return '';
  const offer = ruleOffer(s, t.payee, picked, { raw: t.raw, name: renamedFrom(s, t) ? t.payee : '', bill: billName(s, currentLink(t, picked).linkId) });
  if (!offer) return '';
  const on = !!ui.always[t.id];
  const n = offer.others.length;
  return `
    <label class="check"><input type="checkbox" data-always="${t.id}" ${on ? 'checked' : ''}> Always file ${escapeHtml(offer.label)} under ${escapeHtml(catName(s, picked))}${offer.name ? ` and show it as ${escapeHtml(offer.name)}` : ''}</label>
    ${on && n ? `<label class="check"><input type="checkbox" data-always-past="${t.id}" ${ui.alwaysPast[t.id] ? 'checked' : ''}> Also change ${n} past ${n === 1 ? 'entry' : 'entries'}</label>` : ''}`;
}

// Asked as a pop-up after confirming a whole store group.
export function askRule(store, payee, category, next, opts = {}) {
  const offer = ruleOffer(store.state, payee, category, opts);
  if (!offer) { next?.(); return; }
  const { label, name, existing, others } = offer;
  const s = store.state;
  setTimeout(() => openDialog({
    title: `Always file ${label} under ${catName(s, category)}?`,
    submitLabel: 'Always',
    cancelLabel: 'Just this once',
    body: `
      <p class="muted">Future imports from ${escapeHtml(label)} will be sorted into ${escapeHtml(catName(s, category))} automatically${name ? ` and shown in your app as <strong>${escapeHtml(name)}</strong>` : ''}.${name ? ' The bank\'s original text is still kept.' : ''}${existing ? ` This replaces your rule that files it under ${escapeHtml(catName(s, existing.category))}.` : ''} You can change rules in Settings.</p>
      ${others.length ? `<label class="check"><input type="checkbox" name="fixPast"> Also change ${others.length} past ${escapeHtml(label)} ${others.length === 1 ? 'entry' : 'entries'} to ${escapeHtml(catName(s, category))}</label>` : ''}`,
    onSubmit(form) {
      store.sameAction();
      saveRule(store, offer, form.elements.fixPast?.checked);
      return undefined;
    },
    onClose: () => next?.(),
  }), 60);
}

// ---------- Edit name, amount, withdrawal/deposit ----------
function openEdit(store, t) {
  if (!t) return;
  openDialog({
    title: 'Edit transaction',
    extraButtons: '<button type="button" class="btn danger" data-delete>Delete</button>',
    onOpen(form, close) {
      form.querySelector('[data-delete]').addEventListener('click', () => {
        if (!window.confirm(`Delete ${t.payee || 'this transaction'} (${money(t.amount)}) from Review? It won't be uploaded.`)) return;
        close();
        delete ui.picked[t.id];
        delete ui.link[t.id];
        ui.skipped = ui.skipped.filter((x) => x !== t.id);
        ui.history = ui.history.filter((x) => x !== t.id);
        ui.viewId = null;
        store.update((st) => { st.imports = st.imports.filter((x) => x.id !== t.id); });
        toast('Transaction deleted');
      });
    },
    body: `
      <label class="field">Name shown in your app
        <input name="payee" maxlength="80" autocomplete="off" value="${escapeHtml(t.payee || '')}" placeholder="Store or description">
      </label>
      <label class="field">Amount
        <input class="amount-input" name="amount" type="number" inputmode="decimal" min="0" step="0.01" value="${t.amount}" placeholder="0.00">
      </label>
      <label class="field">Date
        <input name="date" type="date" required value="${escapeHtml(t.date)}">
      </label>
      <div class="field">Type
        <div class="segmented full" role="radiogroup" aria-label="Withdrawal or deposit">
          ${[['expense', 'Withdrawal (−)'], ['income', 'Deposit (+)']].map(([v, label]) => `<label class="seg-radio"><input type="radio" name="type" value="${v}" ${t.type === v ? 'checked' : ''}><span>${label}</span></label>`).join('')}
        </div>
      </div>
      <label class="field">Notes
        <textarea class="note-input" name="note" rows="3" maxlength="1000" placeholder="Optional: anything else about this transaction">${escapeHtml(t.note || '')}</textarea>
      </label>
      ${t.raw && t.type === 'expense' && !neverAlways(t.raw, t.payee, billName(store.state, linkOf(t))) ? `<p class="muted small">Bank text (kept as is): <span class="raw-desc small">${escapeHtml(t.raw)}</span></p>
      <label class="check"><input type="checkbox" name="remember"> Always file future "${escapeHtml(storeKey(cleanPayee(t.raw)).replace(/\b[a-z]/g, (c) => c.toUpperCase()))}" transactions under ${escapeHtml(catName(store.state, ui.picked[t.id] ?? t.category))} and show them with this name</label>` : ''}`,
    onSubmit(form) {
      const el = form.elements;
      const payee = storeName(el.payee.value.trim());
      const amount = round2(Number(el.amount.value));
      const type = el.type.value;
      if (!payee) return 'Enter a name.';
      if (!(amount > 0)) return 'Enter an amount above zero.';
      if (!el.date.value) return 'Choose a date.';
      store.update((st) => {
        const x = st.imports.find((y) => y.id === t.id);
        if (!x) return;
        x.payee = payee;
        x.note = el.note.value.trim();
        x.date = el.date.value;
        if (Math.abs(x.amount - amount) > 0.005) { x.amount = amount; x.splits = null; }
        setDirection(st, x, type);
      });
      if (el.remember?.checked && t.raw && type === 'expense') {
        const cat = ui.picked[t.id] ?? t.category;
        const key = storeKey(cleanPayee(t.raw));
        const renamed = payee.toLowerCase() !== String(cleanPayee(t.raw)).toLowerCase();
        store.update((st) => {
          st.categoryRules = (st.categoryRules || []).filter((r) => r.match.toLowerCase() !== key);
          st.categoryRules.push({ id: uid(), match: key, category: cat, ...(renamed ? { name: payee } : {}), createdAt: new Date().toISOString() });
        });
        toast(`Rule saved: ${key} → ${catName(store.state, cat)}${renamed ? ` as ${payee}` : ''}`);
      } else toast('Saved');
      delete ui.picked[t.id];
      return undefined;
    },
  });
}

// ---------- Split a charge ----------
export function openSplit(store, t, { onSaved, collection = 'transactions' } = {}) {
  if (t.type === 'income') { openIncomeSplit(store, t, { onSaved, collection }); return; }
  const s = store.state;
  const parts = t.splits?.length > 1 ? t.splits.map((p) => ({ ...p })) : [{ category: t.category || 'other', amount: t.amount }, { category: '', amount: '' }];
  const row = (p, i) => `
    <div class="split-row" data-i="${i}">
      <select name="cat${i}" aria-label="Category ${i + 1}">${options(cats(s), p.category, { empty: 'Category…' })}</select>
      <input name="amt${i}" type="number" inputmode="decimal" min="0" step="0.01" value="${p.amount === '' ? '' : p.amount}" placeholder="0.00" aria-label="Amount ${i + 1}">
    </div>`;
  openDialog({
    title: `Split ${t.payee || 'this charge'}`,
    submitLabel: 'Save split',
    extraButtons: t.splits ? '<button type="button" class="btn danger" data-unsplit>Remove split</button>' : '',
    body: `
      <div class="split-total"><span class="muted small">Total</span><strong>${money(t.amount)}</strong></div>
      <div class="split-rows">${parts.map(row).join('')}</div>
      <button type="button" class="btn-link" data-add-part>+ Add another part</button>
      <p class="small" data-left></p>`,
    onOpen(form, close) {
      const rows = form.querySelector('.split-rows');
      const left = form.querySelector('[data-left]');
      const read = () => [...rows.querySelectorAll('.split-row')].map((r) => ({ category: r.querySelector('select').value, amount: Number(r.querySelector('input').value) || 0 }));
      const update = () => {
        const rest = round2(t.amount - read().reduce((a, p) => a + p.amount, 0));
        left.textContent = rest === 0 ? 'Adds up to the total.' : rest > 0 ? `${money(rest)} left to assign` : `${money(-rest)} over the total`;
        left.className = `small ${rest === 0 ? 'text-ok' : 'text-warn'}`;
      };
      // Fill the last empty box with whatever is left, to save typing.
      rows.addEventListener('focusin', (e) => {
        const input = e.target.closest('input');
        if (!input || input.value !== '') return;
        const rest = round2(t.amount - read().reduce((a, p) => a + p.amount, 0));
        if (rest > 0) { input.value = rest; update(); input.select?.(); }
      });
      form.addEventListener('input', update);
      form.addEventListener('change', update);
      form.querySelector('[data-add-part]').addEventListener('click', () => {
        rows.insertAdjacentHTML('beforeend', row({ category: '', amount: '' }, rows.children.length));
      });
      form.querySelector('[data-unsplit]')?.addEventListener('click', () => {
        store.patch(collection, t.id, { splits: null });
        toast('Split removed');
        close();
      });
      update();
    },
    onSubmit(form) {
      const parts2 = [...form.querySelectorAll('.split-row')].map((r) => ({ category: r.querySelector('select').value, amount: round2(Number(r.querySelector('input').value) || 0) })).filter((p) => p.amount > 0);
      if (parts2.length < 2) return 'Enter at least two parts.';
      if (parts2.some((p) => !p.category)) return 'Choose a category for each part.';
      const sum = round2(parts2.reduce((a, p) => a + p.amount, 0));
      if (Math.abs(sum - t.amount) > 0.005) return `The parts add up to ${money(sum)}, but the charge is ${money(t.amount)}.`;
      const biggest = [...parts2].sort((a, b) => b.amount - a.amount)[0];
      store.patch(collection, t.id, { splits: parts2, category: biggest.category, review: false });
      toast('Split saved');
      onSaved?.();
      return undefined;
    },
  });
}

function openIncomeSplit(store, t, { onSaved, collection }) {
  const s = store.state;
  const blank = { source: '', amount: '', note: '', refundOf: '' };
  const parts = isSplitIncome(t) ? t.splits.map((p) => ({ ...p })) : [{ source: t.source || '', amount: t.amount, note: '', refundOf: t.refundOf || '' }, { ...blank }];
  const sourceOpts = (sel) => options(store.state.incomeSources, sel, { empty: 'Income source…' });
  const row = (p, i) => `
    <div class="split-part">
      <div class="split-row">
        <select name="src${i}" aria-label="Income source ${i + 1}">${sourceOpts(p.source)}</select>
        <input name="amt${i}" data-amt type="number" inputmode="decimal" min="0" step="0.01" value="${p.amount}" placeholder="0.00" aria-label="Amount ${i + 1}">
      </div>
      <input name="note${i}" data-note maxlength="120" autocomplete="off" value="${escapeHtml(p.note || '')}" placeholder="Note (optional)" aria-label="Note ${i + 1}">
      <div data-part-refund ${isRefundSource(s, p.source) ? '' : 'hidden'}>${refundPickerHtml(s, { selectedId: p.refundOf || '', excludeId: t.id, amount: p.amount })}</div>
    </div>`;
  const read = (form) => [...form.querySelectorAll('.split-part')].map((r) => {
    const source = r.querySelector('select').value;
    return {
      source,
      amount: round2(Number(r.querySelector('[data-amt]').value) || 0),
      note: r.querySelector('[data-note]').value.trim(),
      refundOf: isRefundSource(store.state, source) ? r.querySelector('input[name=refundOf]').value || null : null,
    };
  });
  openDialog({
    title: `Split ${t.payee || 'this deposit'}`,
    submitLabel: 'Save split',
    extraButtons: isSplitIncome(t) ? '<button type="button" class="btn danger" data-unsplit>Remove split</button>' : '',
    body: `
      <div class="split-total"><span class="muted small">Total</span><strong>${money(t.amount)}</strong></div>
      <div class="split-rows">${parts.map(row).join('')}</div>
      <button type="button" class="btn-link" data-add-part>+ Add another part</button>
      <p class="small" data-left></p>`,
    onOpen(form, close) {
      const rows = form.querySelector('.split-rows');
      const left = form.querySelector('[data-left]');
      const rest = () => round2(t.amount - read(form).reduce((a, p) => a + p.amount, 0));
      const update = () => {
        for (const part of rows.querySelectorAll('.split-part')) suggestSameAmount(part.querySelector('[data-part-refund]'), part.querySelector('[data-amt]').value);
        const r = rest();
        left.textContent = r === 0 ? 'Adds up to the total.' : r > 0 ? `${money(r)} left to assign` : `${money(-r)} over the total`;
        left.className = `small ${r === 0 ? 'text-ok' : 'text-warn'}`;
      };
      // Fill the last empty box with whatever is left, to save typing.
      rows.addEventListener('focusin', (e) => {
        const input = e.target.closest('[data-amt]');
        if (!input || input.value !== '') return;
        const r = rest();
        if (r > 0) { input.value = r; update(); input.select?.(); }
      });
      form.addEventListener('input', update);
      form.addEventListener('change', (e) => {
        const select = e.target.closest('.split-row select');
        if (select) select.closest('.split-part').querySelector('[data-part-refund]').hidden = !isRefundSource(store.state, select.value);
        update();
      });
      form.querySelector('[data-add-part]').addEventListener('click', () => {
        rows.insertAdjacentHTML('beforeend', row(blank, rows.children.length));
      });
      form.querySelector('[data-unsplit]')?.addEventListener('click', () => {
        store.patch(collection, t.id, { splits: null });
        toast('Split removed');
        close();
      });
      update();
    },
    onSubmit(form) {
      const list = read(form).filter((p) => p.amount > 0);
      if (list.length < 2) return 'Enter at least two parts.';
      if (list.some((p) => !p.source)) return 'Choose an income source for each part.';
      const sum = round2(list.reduce((a, p) => a + p.amount, 0));
      if (Math.abs(sum - t.amount) > 0.005) return `The parts add up to ${money(sum)}, but the deposit is ${money(t.amount)}.`;
      const biggest = [...list].sort((a, b) => b.amount - a.amount)[0];
      store.patch(collection, t.id, { splits: list, source: biggest.source, refundOf: null, review: false });
      toast('Split saved');
      onSaved?.();
      return undefined;
    },
  });
}
