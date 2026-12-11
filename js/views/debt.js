import { uid, escapeHtml, money, toast } from '../utils.js';
import { openDialog } from '../dialog.js';
import { barChart } from '../charts.js';
import { progress } from '../ui.js';
import { openTransactionDialog } from '../txdialog.js';
import {
  balance, creditSummary, debtBalance, debtStartFor, debtPaid, totalDebt, allDebts, payoffPlan, DEBT_KINDS,
} from '../finance.js';
import { accountDialog, ordinal } from './money.js';

export function renderDebt(main, store) {
  const s = store.state;
  const credit = creditSummary(s);
  const totals = totalDebt(s);
  const others = s.debts.filter((d) => !d.archived);
  const archived = s.debts.filter((d) => d.archived);

  main.innerHTML = `
    <header class="page-header page-header-row">
      <h1>Debt</h1>
      <button class="btn" type="button" data-action="add-debt">Add debt</button>
    </header>

    <section class="card hero">
      <span class="stat-label">Total debt</span>
      <span class="hero-value">${money(totals.total)}</span>
      <div class="hero-split">
        <span><span class="muted small block">Credit cards</span><strong>${money(totals.cards)}</strong></span>
        <span><span class="muted small block">Other debts</span><strong>${money(totals.other)}</strong></span>
        <span><span class="muted small block">Credit available</span><strong>${money(credit.available)}</strong></span>
      </div>
      ${credit.limit ? `
        <div class="hero-util">
          <div class="goal-month-row small"><span>Credit used</span><span>${money(credit.used)} of ${money(credit.limit)} · ${Math.round(credit.utilization * 100)}%</span></div>
          ${progress(credit.utilization, credit.utilization >= 0.7 ? 'over' : credit.utilization >= 0.3 ? 'warn' : 'ok', 'Total credit used')}
          <p class="muted small">Keeping usage under 30% helps your credit score.</p>
        </div>` : ''}
    </section>

    <section class="card">
      <div class="card-head">
        <h2>Credit cards</h2>
        <button class="btn secondary" type="button" data-action="add-card">Add card</button>
      </div>
      ${credit.cards.length ? `
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th scope="col">Card</th><th scope="col" class="num">Used</th><th scope="col" class="num">Available</th></tr></thead>
            <tbody>
              ${credit.cards.map((c) => {
                const used = Math.max(0, balance(s, c));
                const limit = Number(c.creditLimit) || 0;
                return `
                  <tr class="click-row" data-action="edit-card" data-id="${c.id}" tabindex="0">
                    <td><strong>${escapeHtml(c.name)}</strong><span class="muted small block">${limit ? `${money(limit)} line` : 'Line not set'} · ${c.apr ? `${c.apr}%` : 'rate not set'}${c.dueDay ? ` · due ${ordinal(c.dueDay)}` : ''}</span></td>
                    <td class="num">${money(used)}</td>
                    <td class="num">${limit ? money(Math.max(0, limit - used)) : '—'}</td>
                  </tr>`;
              }).join('')}
            </tbody>
            <tfoot><tr><th scope="row">Total</th><td class="num">${money(credit.used)}</td><td class="num">${money(credit.available)}</td></tr></tfoot>
          </table>
        </div>
        <p class="muted small">Tap a card to update its credit line, amount used or interest rate. To pay a card, use Transfer from your checking account.</p>
        <div class="btn-row"><button class="btn secondary" type="button" data-action="pay-card">Pay a card</button></div>`
      : '<p class="muted">No credit cards yet.</p>'}
    </section>

    <section class="card">
      <h2>Other debts</h2>
      ${others.length ? Object.keys(DEBT_KINDS).map((kind) => {
        const list = others.filter((d) => d.kind === kind);
        if (!list.length) return '';
        return `<h3 class="sub-head">${DEBT_KINDS[kind]}</h3>${list.map((d) => debtRow(s, d)).join('')}`;
      }).join('') : '<p class="muted">Add loans, medical bills, collections, taxes and other debts.</p>'}
      ${archived.length ? `<details class="archived"><summary>Paid off / archived (${archived.length})</summary>${archived.map((d) => debtRow(s, d)).join('')}</details>` : ''}
      <p class="muted small">Balances go down as you log payments. Interest isn't added automatically, so update balances from your statements now and then.</p>
    </section>

    ${payoffSection(s)}
  `;
  bind(main, store);
}

function debtRow(s, d) {
  const bal = debtBalance(s, d);
  const bits = [
    d.kind === 'collection' && d.agency ? `Agency: ${d.agency}` : '',
    d.kind === 'medical' && d.agency ? `In collections: ${d.agency}` : '',
    (d.kind === 'tax' || d.kind === 'medical' || d.kind === 'collection') ? (d.paymentPlan ? 'Payment plan' : 'No payment plan') : '',
    d.apr ? `${d.apr}%` : '',
    d.minPayment ? `${money(d.minPayment)}/mo` : '',
    d.dueDay ? `due ${ordinal(d.dueDay)}` : '',
  ].filter(Boolean);
  return `
    <button type="button" class="entry-row" data-action="edit-debt" data-id="${d.id}">
      <span class="entry-main">
        <span class="entry-title">${escapeHtml(d.name)}</span>
        <span class="entry-sub muted">${escapeHtml(bits.join(' · ') || 'Tap to add details')}</span>
      </span>
      <span class="entry-nums"><span>${money(bal)}</span>${debtPaid(s, d) ? `<span class="muted small">${money(debtPaid(s, d))} paid</span>` : ''}</span>
    </button>`;
}

const monthsLabel = (n) => {
  const y = Math.floor(n / 12);
  const m = n % 12;
  return [y ? `${y} year${y === 1 ? '' : 's'}` : '', m ? `${m} month${m === 1 ? '' : 's'}` : ''].filter(Boolean).join(' ') || '0 months';
};
const dateIn = (n) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth() + n, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
};

const dateShort = (n) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth() + n, 1).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
};

function payoffSection(s) {
  const debts = allDebts(s);
  if (!debts.length) {
    return `
      <section class="card">
        <h2>Payoff plan</h2>
        <p class="muted">Once your debts have balances, interest rates and minimum payments, this shows the fastest, cheapest way to pay them off.</p>
      </section>`;
  }
  const minTotal = debts.reduce((a, d) => a + d.min, 0);
  const budget = Math.max(Number(s.settings.debtBudget) || 0, 0) || minTotal;
  const strategy = s.settings.payoffStrategy || 'avalanche';
  const plan = payoffPlan(debts, budget, strategy);
  const other = payoffPlan(debts, budget, strategy === 'avalanche' ? 'snowball' : 'avalanche');
  const minsOnly = payoffPlan(debts, minTotal, strategy);
  const missing = debts.filter((d) => !d.apr || !d.min);

  const step = Math.max(1, Math.ceil(plan.months / 36));
  const buckets = [];
  for (let i = 0; i < plan.timeline.length; i += step) {
    const d = new Date();
    const when = new Date(d.getFullYear(), d.getMonth() + i, 1);
    const v = plan.timeline[i];
    buckets.push({
      label: when.toLocaleDateString(undefined, { month: 'short' }) + (when.getMonth() === 0 || i === 0 ? ` '${String(when.getFullYear()).slice(2)}` : ''),
      showLabel: i === 0 || (i / step) % Math.max(1, Math.round(6 / step)) === 0,
      title: when.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
      total: v,
      segments: [{ value: v, color: 'var(--series-8)' }],
      tip: `<div class="tip-title">${when.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</div><div class="tip-total"><span>Still owed</span><strong>${money(v)}</strong></div>`,
    });
  }
  const savedVsOther = other.totalInterest - plan.totalInterest;
  const savedVsMins = minsOnly.totalInterest - plan.totalInterest;

  return `
    <section class="card">
      <h2>Payoff plan</h2>
      <div class="form-grid tight two">
        <label class="field">Monthly amount for debt
          <input id="debt-budget" type="number" inputmode="decimal" min="0" step="1" value="${budget ? Math.round(budget * 100) / 100 : ''}" placeholder="0">
        </label>
        <div class="field">Strategy
          <div class="segmented full" role="group" aria-label="Strategy">
            <button type="button" class="seg${strategy === 'avalanche' ? ' active' : ''}" aria-pressed="${strategy === 'avalanche'}" data-action="strategy" data-strategy="avalanche">Highest interest</button>
            <button type="button" class="seg${strategy === 'snowball' ? ' active' : ''}" aria-pressed="${strategy === 'snowball'}" data-action="strategy" data-strategy="snowball">Smallest balance</button>
          </div>
        </div>
      </div>
      <p class="muted small">Minimum payments add up to ${money(minTotal)}. Anything above that goes to the ${strategy === 'avalanche' ? 'highest-interest' : 'smallest'} debt first.${strategy === 'avalanche' ? ' This saves the most money.' : ' This gets quick wins.'}</p>
      ${budget < minTotal ? '<p class="text-over small"><span aria-hidden="true">!</span> This is less than your minimum payments.</p>' : ''}

      ${plan.stuck ? `<p class="notice-inline"><span aria-hidden="true">&#9888;</span> At this amount, some debts never get paid off because interest grows faster than the payments. Try a higher monthly amount.</p>` : `
      <div class="stat-grid three plan-stats">
        <div class="stat"><span class="stat-label">Debt-free</span><span class="stat-value">${dateIn(plan.months)}</span><span class="muted small">in ${monthsLabel(plan.months)}</span></div>
        <div class="stat"><span class="stat-label">Total interest</span><span class="stat-value">${money(plan.totalInterest)}</span><span class="muted small">${savedVsOther > 0.5 ? `${money(savedVsOther)} less than the other strategy` : savedVsOther < -0.5 ? `${money(-savedVsOther)} more than "${strategy === 'avalanche' ? 'smallest balance' : 'highest interest'}"` : 'Same as the other strategy'}</span></div>
        <div class="stat"><span class="stat-label">vs. minimums only</span><span class="stat-value">${minsOnly.stuck ? 'Never' : money(Math.max(0, savedVsMins))}</span><span class="muted small">${minsOnly.stuck ? 'Minimums alone never finish' : budget > minTotal ? `interest saved · ${Math.max(0, minsOnly.months - plan.months)} months sooner` : 'Add extra to save interest'}</span></div>
      </div>`}

      <h3 class="sub-head">Pay this month</h3>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th scope="col">Debt</th><th scope="col" class="num">Pay</th><th scope="col" class="num">Paid off</th></tr></thead>
          <tbody>
            ${plan.order.map((d, i) => `
              <tr>
                <td>${escapeHtml(d.name)}${i === plan.order.findIndex((x) => x.firstPayment > x.min + 0.005) ? ' <span class="chip ok">Focus</span>' : ''}<span class="muted small block">${d.apr ? `${d.apr}% interest` : 'rate not set'} · ${money(d.balance)}</span></td>
                <td class="num">${money(d.firstPayment)}</td>
                <td class="num">${d.paidOffMonth ? dateShort(d.paidOffMonth) : '—'}</td>
              </tr>`).join('')}
          </tbody>
          <tfoot><tr><th scope="row">Total</th><td class="num">${money(plan.order.reduce((a, d) => a + d.firstPayment, 0))}</td><td></td></tr></tfoot>
        </table>
      </div>
      ${missing.length ? `<p class="muted small"><span aria-hidden="true">&#9888;</span> Missing interest rate or minimum payment for ${escapeHtml(missing.map((d) => d.name).join(', '))}. Add them for an accurate plan.</p>` : ''}

      ${plan.stuck ? '' : `
      <h3 class="sub-head">Total owed over time</h3>
      ${barChart({ buckets, format: (v) => money(v), tickFormat: (v) => money(v).replace(/\.00$/, ''), label: 'Total debt over time' })}`}
    </section>`;
}

function debtDialog(store, d) {
  const s = store.state;
  const paid = d ? debtPaid(s, d) : 0;
  let extra = '';
  if (d) {
    extra = '<button type="button" class="btn secondary" data-pay>Log payment</button>';
    extra += paid ? `<button type="button" class="btn danger" data-archive>${d.archived ? 'Restore' : 'Archive'}</button>` : '<button type="button" class="btn danger" data-delete>Delete</button>';
  }
  const kind = d?.kind || 'loan';
  openDialog({
    title: d ? d.name : 'Add debt',
    submitLabel: d ? 'Save' : 'Add debt',
    extraButtons: extra,
    body: `
      <label class="field">Name<input name="name" required maxlength="50" value="${escapeHtml(d?.name || '')}" placeholder="e.g. Car loan"></label>
      <label class="field">Type
        <select name="kind">${Object.entries(DEBT_KINDS).map(([id, l]) => `<option value="${id}" ${id === kind ? 'selected' : ''}>${l}</option>`).join('')}</select>
      </label>
      <div class="form-grid tight two">
        <label class="field">Balance owed now<input name="balance" type="number" inputmode="decimal" min="0" step="0.01" value="${d && debtBalance(s, d) ? debtBalance(s, d) : ''}" placeholder="0.00"></label>
        <label class="field">Interest rate (APR %)<input name="apr" type="number" inputmode="decimal" min="0" step="0.01" value="${d?.apr ?? ''}" placeholder="0"></label>
        <label class="field">Minimum payment<input name="minPayment" type="number" inputmode="decimal" min="0" step="0.01" value="${d?.minPayment ?? ''}" placeholder="0.00"></label>
        <label class="field">Due day of month<input name="dueDay" type="number" inputmode="numeric" min="1" max="31" value="${d?.dueDay ?? ''}" placeholder="1–31"></label>
      </div>
      <label class="field" data-agency><span data-agency-label>Collection agency</span><input name="agency" maxlength="60" value="${escapeHtml(d?.agency || '')}" placeholder="Optional"></label>
      <label class="check" data-plan><input type="checkbox" name="paymentPlan" ${d?.paymentPlan ? 'checked' : ''}> On a payment plan</label>
      <label class="field">Note<input name="note" maxlength="200" value="${escapeHtml(d?.note || '')}" placeholder="Optional"></label>`,
    onOpen(form, close) {
      const el = form.elements;
      const sync = () => {
        const k = el.kind.value;
        form.querySelector('[data-agency]').hidden = !(k === 'collection' || k === 'medical');
        form.querySelector('[data-agency-label]').textContent = k === 'medical' ? 'Collection agency (if in collections)' : 'Collection agency';
        form.querySelector('[data-plan]').hidden = !(k === 'tax' || k === 'medical' || k === 'collection');
      };
      el.kind.addEventListener('change', sync);
      sync();
      form.querySelector('[data-pay]')?.addEventListener('click', () => {
        close();
        const from = s.accounts.find((a) => a.type === 'checking' && !a.archived);
        openTransactionDialog(store, { title: `Payment on ${d.name}`, preset: { type: 'expense', category: 'debt', debtId: d.id, payee: d.name, amount: d.minPayment || '', accountId: from?.id } });
      });
      form.querySelector('[data-delete]')?.addEventListener('click', () => {
        if (!confirm(`Delete "${d.name}"?`)) return;
        close();
        store.update((st) => {
          st.debts = st.debts.filter((x) => x.id !== d.id);
          st.recurring.forEach((r) => { if (r.debtId === d.id) r.debtId = null; });
        });
      });
      form.querySelector('[data-archive]')?.addEventListener('click', () => {
        close();
        store.patch('debts', d.id, { archived: !d.archived });
      });
    },
    onSubmit(form) {
      const el = form.elements;
      const name = el.name.value.trim();
      if (!name) return 'Enter a name.';
      const num = (x) => (x.value === '' ? null : Number(x.value));
      const data = {
        name,
        kind: el.kind.value,
        apr: num(el.apr),
        minPayment: num(el.minPayment),
        dueDay: num(el.dueDay),
        agency: el.agency.value.trim(),
        paymentPlan: el.paymentPlan.checked,
        note: el.note.value.trim(),
      };
      if (data.dueDay != null && !(data.dueDay >= 1 && data.dueDay <= 31)) return 'Due day should be between 1 and 31.';
      const current = Number(el.balance.value) || 0;
      store.update((st) => {
        let debt = d && st.debts.find((x) => x.id === d.id);
        if (!debt) {
          debt = { id: uid(), archived: false, createdAt: new Date().toISOString() };
          st.debts.push(debt);
        }
        Object.assign(debt, data);
        debt.startingBalance = debtStartFor(st, debt, current);
      });
      toast('Saved');
      return undefined;
    },
  });
}

function bind(main, store) {
  main.onclick = (ev) => {
    const btn = ev.target.closest('[data-action]');
    if (!btn || !main.contains(btn)) return undefined;
    const s = store.state;
    const id = btn.dataset.id;
    switch (btn.dataset.action) {
      case 'add-debt': return debtDialog(store);
      case 'edit-debt': return debtDialog(store, s.debts.find((d) => d.id === id));
      case 'add-card': return accountDialog(store, null, { type: 'credit' });
      case 'edit-card': return accountDialog(store, s.accounts.find((a) => a.id === id));
      case 'pay-card': {
        const from = s.accounts.find((a) => a.type === 'checking' && !a.archived);
        const card = creditSummary(s).cards[0];
        return openTransactionDialog(store, { title: 'Pay a credit card', preset: { type: 'transfer', accountId: from?.id, toAccountId: card?.id } });
      }
      case 'strategy': return store.update((st) => { st.settings.payoffStrategy = btn.dataset.strategy; });
      default: return undefined;
    }
  };
  main.onkeydown = (ev) => {
    if (ev.key === 'Enter' && ev.target.matches('tr[data-action]')) ev.target.click();
  };
  main.onchange = (ev) => {
    if (ev.target.id === 'debt-budget') {
      const v = Number(ev.target.value);
      store.update((st) => { st.settings.debtBudget = v > 0 ? v : null; });
    }
  };
}
