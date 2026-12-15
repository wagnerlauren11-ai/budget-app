// Review imported transactions: first by store (one tap per group), then one at a time,
// then an overview of everything by date with an "Upload all" button. Imports wait in
// state.imports and don't count anywhere until they're uploaded.
// Also the "Always file this here?" rule prompt and the split dialog.
import { uid, escapeHtml, money, toast } from '../utils.js';
import { openDialog } from '../dialog.js';
import { options } from '../ui.js';
import { parseDate, round2 } from '../finance.js';
import { toReview, storeKey, isUnsure, ruleFor, storeName, setDirection } from '../categorize.js';

const ui = { phase: null, skipped: [], picked: {} };

const cats = (s) => s.categories.filter((c) => !c.archived && c.auto !== 'savings');
const catName = (s, id) => s.categories.find((c) => c.id === id)?.name || 'Other';
const acctName = (s, id) => s.accounts.find((a) => a.id === id)?.name || '';
const dateLabel = (k) => parseDate(k).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

function groupsOf(s) {
  const map = new Map();
  for (const t of toReview(s)) {
    if (t.type !== 'expense') continue;
    const k = storeKey(t.payee);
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

export function reviewCount(s) { return s.imports.length; }

export function renderReview(s) {
  const all = toReview(s);
  if (!all.length && s.imports.length) return overviewView(s);
  if (!all.length) {
    ui.phase = null;
    ui.skipped = [];
    return `
      <section class="card review-done">
        <span class="review-done-icon" aria-hidden="true">&#10003;</span>
        <h2>All caught up</h2>
        <p class="muted">Every imported transaction has been checked. New imports show up here.</p>
        <div class="btn-row"><a class="btn secondary" href="#/money/activity">See transactions</a></div>
        ${filesLink}
      </section>`;
  }
  const groups = groupsOf(s);
  if (!ui.phase) ui.phase = groups.length ? 'groups' : 'single';
  if (ui.phase === 'groups' && !groups.length) ui.phase = 'single';
  return ui.phase === 'groups' ? groupsView(s, groups, all) : singleView(s, all, groups);
}

const filesLink = '<button type="button" class="btn-link small" data-action="bank-files">Bank files: view, rescan or delete</button>';

function groupsView(s, groups, all) {
  const inGroups = groups.reduce((a, g) => a + g.list.length, 0);
  return `
    <section class="card">
      <div class="card-head">
        <div>
          <h2>Review by store</h2>
          <p class="muted small">${all.length} to review · ${groups.length} store${groups.length === 1 ? '' : 's'} with more than one charge. Set each store's category, then go one at a time through the rest.</p>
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
                <span class="muted small block">${g.list.length} charges · ${money(g.total)}${mixed ? ` · mixed: ${Object.entries(g.counts).map(([c, n]) => `${n} ${escapeHtml(catName(s, c))}`).join(', ')}` : ''}</span>
              </span>
              ${g.unsure ? '<span class="chip warn">Check this</span>' : ''}
            </div>
            <div class="group-actions">
              <select data-group-cat="${escapeHtml(g.key)}" aria-label="Category for ${escapeHtml(g.name)}">${options(cats(s), ui.picked[g.key] || g.suggested)}</select>
              <button class="btn" type="button" data-action="confirm-group" data-key="${escapeHtml(g.key)}">Confirm</button>
            </div>
            <details class="group-items">
              <summary class="small">See ${g.list.length} charges</summary>
              ${g.list.map((t) => `
                <button type="button" class="entry-row" data-action="review-one" data-id="${t.id}">
                  <span class="entry-main"><span class="entry-title">${escapeHtml(t.payee)}</span><span class="entry-sub muted">${dateLabel(t.date)} · ${escapeHtml(acctName(s, t.accountId))} · ${escapeHtml(catName(s, t.category))}</span></span>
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

function singleView(s, all, groups) {
  const order = [...all.filter((t) => !ui.skipped.includes(t.id)), ...all.filter((t) => ui.skipped.includes(t.id))];
  const t = order[0];
  const done = s.imports.filter((x) => !x.review).length;
  const total = done + all.length;
  const picked = ui.picked[t.id] ?? (t.type === 'expense' ? t.category : t.source);
  return `
    <section class="card review-card">
      <div class="review-progress">
        <span class="muted small">To review</span>
        <span class="muted small">${all.length} left</span>
      </div>
      ${progressBar(total ? done / total : 0)}
      <div class="review-main">
        <span class="review-payee">${escapeHtml(t.payee || 'No description')}</span>
        <span class="review-amt ${t.type === 'income' ? 'in' : ''}">${t.type === 'income' ? '+' : '&minus;'}${money(t.amount)}</span>
        <span class="muted small">${t.type === 'income' ? 'Deposit' : 'Withdrawal'} · ${dateLabel(t.date)} · ${escapeHtml(acctName(s, t.accountId))}</span>
        ${isUnsure(t) && t.type === 'expense' ? `<span class="chip warn">Check this${t.guess === 'none' ? ': no match found' : ': best guess'}</span>` : ''}
        ${t.splits ? `<span class="chip neutral">Split: ${t.splits.map((p) => `${escapeHtml(catName(s, p.category))} ${money(p.amount)}`).join(' + ')}</span>` : ''}
      </div>
      ${t.type === 'expense' ? `
        <div class="muted small" style="margin-bottom:6px">Category</div>
        <div class="cat-pills" role="radiogroup" aria-label="Category">
          ${cats(s).map((c) => `<button type="button" class="cat-pill${c.id === picked && !t.splits ? ' active' : ''}" role="radio" aria-checked="${c.id === picked && !t.splits}" data-action="pick-cat" data-id="${t.id}" data-cat="${c.id}">${escapeHtml(c.name)}</button>`).join('')}
        </div>` : `
        <label class="field">Income source
          <select data-pick-src="${t.id}"><option value="">Choose…</option>${options(s.incomeSources, picked)}</select>
        </label>`}
      <div class="review-buttons">
        <button class="btn secondary" type="button" data-action="edit-review" data-id="${t.id}">Edit</button>
        ${t.type === 'expense' ? `<button class="btn secondary" type="button" data-action="split" data-id="${t.id}">Split</button>` : ''}
        <button class="btn secondary" type="button" data-action="skip" data-id="${t.id}">Skip</button>
        <button class="btn review-ok" type="button" data-action="looks-right" data-id="${t.id}">Looks right</button>
      </div>
      ${groups.length ? '<button type="button" class="btn-link small" data-action="review-groups">Back to stores</button>' : ''}
      ${filesLink}
    </section>`;
}

// ---------- Overview: everything checked, ready to upload ----------
function overviewView(s) {
  const list = [...s.imports].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt?.localeCompare(b.createdAt || '') || 0);
  const out = round2(list.filter((t) => t.type === 'expense').reduce((a, t) => a + t.amount, 0));
  const inn = round2(list.filter((t) => t.type === 'income').reduce((a, t) => a + t.amount, 0));
  return `
    <section class="card">
      <div class="card-head">
        <div>
          <h2>Check and upload</h2>
          <p class="muted small">${list.length} transaction${list.length === 1 ? '' : 's'} reviewed · ${money(out)} out · ${money(inn)} in. Change anything below, then upload them. Until then they don't count in your budgets or balances.</p>
        </div>
      </div>
      <div class="ov-list">
        ${list.map((t) => `
          <div class="ov-row">
            <div class="ov-top">
              <span class="ov-name">
                <strong>${escapeHtml(t.payee || 'No description')}</strong>
                <span class="muted small block">${dateLabel(t.date)} · ${t.type === 'income' ? 'Deposit' : 'Withdrawal'} · ${escapeHtml(acctName(s, t.accountId))}</span>
              </span>
              <span class="amt ${t.type === 'income' ? 'in' : ''}">${t.type === 'income' ? '+' : '&minus;'}${money(t.amount)}</span>
            </div>
            <div class="ov-actions">
              ${t.type === 'expense'
                ? (t.splits ? `<span class="chip neutral">Split: ${t.splits.map((p) => `${escapeHtml(catName(s, p.category))} ${money(p.amount)}`).join(' + ')}</span>`
                  : `<select data-ov-cat="${t.id}" aria-label="Category for ${escapeHtml(t.payee)}">${options(cats(s), t.category || 'other')}</select>`)
                : `<select data-ov-src="${t.id}" aria-label="Income source for ${escapeHtml(t.payee)}"><option value="">Income source…</option>${options(s.incomeSources, t.source)}</select>`}
              <button class="btn secondary" type="button" data-action="edit-review" data-id="${t.id}">Edit</button>
            </div>
          </div>`).join('')}
      </div>
      <div class="calc-actions">
        <button class="btn secondary" type="button" data-action="review-again">Review again</button>
        <button class="btn" type="button" data-action="upload-all">Upload all ${list.length} transaction${list.length === 1 ? '' : 's'}</button>
      </div>
      ${filesLink}
    </section>`;
}

const progressBar = (p) => `<span class="progress ok"><span style="width:${Math.round(p * 100)}%"></span></span>`;

// ---------- Actions (called from the Money page's click handler) ----------
export function reviewClick(store, btn) {
  const s = store.state;
  const id = btn.dataset.id;
  switch (btn.dataset.action) {
    case 'review-single': ui.phase = 'single'; return true;
    case 'review-groups': ui.phase = 'groups'; return true;
    case 'confirm-group': {
      const g = groupsOf(s).find((x) => x.key === btn.dataset.key);
      const cat = btn.closest('.group-row').querySelector('select').value;
      confirm(store, g.list.map((t) => t.id), { category: cat });
      if (cat !== g.suggested || g.unsure) askRule(store, g.name, cat);
      return false;
    }
    case 'confirm-all-groups': {
      const groups = groupsOf(s);
      const changed = [];
      store.update((st) => {
        for (const g of groups) {
          const sel = document.querySelector(`[data-group-cat="${CSS.escape(g.key)}"]`);
          const cat = sel?.value || g.suggested;
          for (const t of g.list) Object.assign(st.imports.find((x) => x.id === t.id), { category: cat, review: false, splits: null });
          if (cat !== g.suggested || g.unsure) changed.push([g.name, cat]);
        }
      });
      toast(`Confirmed ${groups.reduce((a, g) => a + g.list.length, 0)} transactions`);
      ui.phase = 'single';
      askRules(store, changed);
      return false;
    }
    case 'review-one': {
      ui.phase = 'single';
      ui.skipped = toReview(s).filter((t) => t.id !== id).map((t) => t.id);
      return true;
    }
    case 'pick-cat': ui.picked[id] = btn.dataset.cat; return true;
    case 'skip':
      ui.skipped = [...ui.skipped.filter((x) => x !== id), id];
      return true;
    case 'looks-right': {
      const t = s.imports.find((x) => x.id === id);
      if (t.type === 'income') {
        confirm(store, [id], { source: ui.picked[id] ?? t.source ?? null });
        return false;
      }
      const cat = ui.picked[id] ?? t.category;
      const changed = cat !== t.category || isUnsure(t);
      confirm(store, [id], t.splits && ui.picked[id] == null ? {} : { category: cat, splits: ui.picked[id] != null ? null : t.splits });
      if (changed && !t.splits) askRule(store, t.payee, cat);
      return false;
    }
    case 'edit-review': {
      openEdit(store, s.imports.find((x) => x.id === id));
      return false;
    }
    case 'upload-all': {
      const n = s.imports.length;
      store.update((st) => {
        for (const t of st.imports) st.transactions.push({ ...t, review: false });
        st.imports = [];
      });
      ui.phase = null;
      toast(`Uploaded ${n} transaction${n === 1 ? '' : 's'}. They now count in your budgets and balances.`);
      return false;
    }
    case 'review-again': {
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
  if (el.dataset.ovCat) {
    store.update((st) => { const t = st.imports.find((x) => x.id === el.dataset.ovCat); if (t) Object.assign(t, { category: el.value, splits: null }); });
    return false;
  }
  if (el.dataset.ovSrc) {
    store.update((st) => { const t = st.imports.find((x) => x.id === el.dataset.ovSrc); if (t) t.source = el.value || null; });
    return false;
  }
  if (el.dataset.pickSrc) { ui.picked[el.dataset.pickSrc] = el.value || null; return true; }
  if (el.dataset.groupCat) { ui.picked[el.dataset.groupCat] = el.value; return false; }
  return null;
}

function confirm(store, ids, patch) {
  store.update((st) => {
    for (const id of ids) {
      const t = st.imports.find((x) => x.id === id);
      if (t) Object.assign(t, patch, { review: false });
    }
  });
  for (const id of ids) delete ui.picked[id];
  ui.skipped = ui.skipped.filter((x) => !ids.includes(x));
}

// ---------- "Always file this here?" ----------
function askRules(store, list) {
  if (!list.length) return;
  const [[name, cat], ...rest] = list;
  askRule(store, name, cat, () => askRules(store, rest));
}

export function askRule(store, payee, category, next) {
  const s = store.state;
  const key = storeKey(payee);
  const existing = ruleFor(s, payee);
  if (existing && existing.category === category) { next?.(); return; }
  const others = s.transactions.filter((t) => t.type === 'expense' && !t.review && !t.splits && storeKey(t.payee) === key && t.category !== category);
  const label = key.replace(/\b[a-z]/g, (c) => c.toUpperCase());
  setTimeout(() => openDialog({
    title: `Always file ${label} under ${catName(s, category)}?`,
    submitLabel: 'Always',
    cancelLabel: 'Just this once',
    body: `
      <p class="muted">Future imports from ${escapeHtml(label)} will be sorted into ${escapeHtml(catName(s, category))} automatically.${existing ? ` This replaces your rule that files it under ${escapeHtml(catName(s, existing.category))}.` : ''} You can change rules in Settings.</p>
      ${others.length ? `<label class="check"><input type="checkbox" name="fixPast"> Also change ${others.length} past ${escapeHtml(label)} ${others.length === 1 ? 'entry' : 'entries'} to ${escapeHtml(catName(s, category))}</label>` : ''}`,
    onSubmit(form) {
      const fixPast = form.elements.fixPast?.checked;
      store.update((st) => {
        st.categoryRules = (st.categoryRules || []).filter((r) => r.match.toLowerCase() !== key);
        st.categoryRules.push({ id: uid(), match: key, category, createdAt: new Date().toISOString() });
        if (fixPast) for (const o of others) { const t = st.transactions.find((x) => x.id === o.id); if (t) t.category = category; }
      });
      toast(`Rule saved: ${label} → ${catName(s, category)}`);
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
    body: `
      <label class="field">Name
        <input name="payee" maxlength="80" autocomplete="off" value="${escapeHtml(t.payee || '')}" placeholder="Store or description">
      </label>
      <label class="field">Amount
        <input class="amount-input" name="amount" type="number" inputmode="decimal" min="0" step="0.01" value="${t.amount}" placeholder="0.00">
      </label>
      <div class="field">Type
        <div class="segmented full" role="radiogroup" aria-label="Withdrawal or deposit">
          ${[['expense', 'Withdrawal (−)'], ['income', 'Deposit (+)']].map(([v, label]) => `<label class="seg-radio"><input type="radio" name="type" value="${v}" ${t.type === v ? 'checked' : ''}><span>${label}</span></label>`).join('')}
        </div>
      </div>`,
    onSubmit(form) {
      const el = form.elements;
      const payee = storeName(el.payee.value.trim());
      const amount = round2(Number(el.amount.value));
      const type = el.type.value;
      if (!payee) return 'Enter a name.';
      if (!(amount > 0)) return 'Enter an amount above zero.';
      store.update((st) => {
        const x = st.imports.find((y) => y.id === t.id);
        if (!x) return;
        x.payee = payee;
        if (Math.abs(x.amount - amount) > 0.005) { x.amount = amount; x.splits = null; }
        setDirection(st, x, type);
      });
      delete ui.picked[t.id];
      toast('Saved');
      return undefined;
    },
  });
}

// ---------- Split a charge ----------
export function openSplit(store, t, { onSaved, collection = 'transactions' } = {}) {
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
