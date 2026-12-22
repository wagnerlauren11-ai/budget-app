import { registerFixer } from '../attention.js';
import { uid, escapeHtml, toast, formatDate } from '../utils.js';
import { openDialog } from '../dialog.js';

// Notes, plus links to Settings. Item notes (on bills, debts, etc.) are gathered here too.
export function renderMore(main, store) {
  const s = store.state;
  const notes = [...s.notes].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  const itemNotes = [
    ...s.recurring.filter((x) => x.note).map((x) => ({ where: 'Bills', name: x.name, note: x.note, href: '#/bills' })),
    ...s.debts.filter((x) => x.note).map((x) => ({ where: 'Debt', name: x.name, note: x.note, href: '#/debt' })),
    ...s.accounts.filter((x) => x.note).map((x) => ({ where: 'Accounts', name: x.name, note: x.note, href: '#/money/accounts' })),
    ...s.transactions.filter((x) => x.note).slice(-30).reverse().map((x) => ({ where: 'Transaction', name: `${x.payee || 'Transaction'} · ${x.date}`, note: x.note, href: '#/money' })),
    ...s.timeEntries.filter((x) => x.note).slice(-30).reverse().map((x) => ({ where: 'Time', name: s.projects.find((p) => p.id === x.projectId)?.name || 'Time entry', note: x.note, href: '#/time' })),
  ];

  main.innerHTML = `
    <header class="page-header"><h1>More</h1></header>

    <nav class="card link-list" aria-label="More sections">
      <a href="#/money/savings" class="entry-row"><span class="entry-main"><span class="entry-title">Savings goals</span><span class="entry-sub muted">Add and track goals</span></span><span aria-hidden="true">&#8250;</span></a>
      <a href="#/money/budget" class="entry-row"><span class="entry-main"><span class="entry-title">Budget</span><span class="entry-sub muted">Spending budgets and monthly summary</span></span><span aria-hidden="true">&#8250;</span></a>
      <a href="#/settings" class="entry-row"><span class="entry-main"><span class="entry-title">Settings</span><span class="entry-sub muted">Week start, transfer day, income sources, backup</span></span><span aria-hidden="true">&#8250;</span></a>
    </nav>

    <section class="card">
      <div class="card-head">
        <h2>Notes</h2>
        <button class="btn secondary" type="button" data-action="add-note">Add note</button>
      </div>
      ${notes.length ? notes.map((n) => `
        <button type="button" class="entry-row note-row" data-action="edit-note" data-id="${n.id}">
          <span class="entry-main">
            <span class="entry-title">${escapeHtml(n.regarding || 'Note')}</span>
            <span class="note-text">${escapeHtml(n.text)}</span>
            <span class="entry-sub muted">${formatDate(n.updatedAt || n.createdAt)}</span>
          </span>
        </button>`).join('') : '<p class="muted">Write down anything to remember: account details to check, things to ask about a bill, plans for next month.</p>'}
    </section>

    ${itemNotes.length ? `
      <section class="card">
        <h2>Notes on items</h2>
        <p class="muted small">Notes you added to bills, debts, accounts, transactions and time entries.</p>
        ${itemNotes.map((x) => `
          <a class="entry-row note-row" href="${x.href}">
            <span class="entry-main">
              <span class="entry-title">${escapeHtml(x.name)} <span class="muted small">· ${x.where}</span></span>
              <span class="note-text">${escapeHtml(x.note)}</span>
            </span>
          </a>`).join('')}
      </section>` : ''}
  `;

  main.onclick = (ev) => {
    const btn = ev.target.closest('[data-action]');
    if (!btn || !main.contains(btn)) return;
    if (btn.dataset.action === 'add-note') noteDialog(store);
    if (btn.dataset.action === 'edit-note') noteDialog(store, store.state.notes.find((n) => n.id === btn.dataset.id));
  };
}

function noteDialog(store, n) {
  openDialog({
    title: n ? 'Edit note' : 'New note',
    extraButtons: n ? '<button type="button" class="btn danger" data-delete>Delete</button>' : '',
    body: `
      <label class="field">Regarding<input name="regarding" maxlength="80" value="${escapeHtml(n?.regarding || '')}" placeholder="e.g. Rent, Car loan, Taxes"></label>
      <label class="field">Note<textarea name="text" rows="6" maxlength="4000">${escapeHtml(n?.text || '')}</textarea></label>`,
    onOpen(form, close) {
      form.querySelector('[data-delete]')?.addEventListener('click', () => {
        if (!confirm('Delete this note?')) return;
        close();
        store.remove('notes', n.id);
        toast('Note deleted');
      });
    },
    onSubmit(form) {
      const regarding = form.elements.regarding.value.trim();
      const text = form.elements.text.value.trim();
      if (!regarding && !text) return 'Write something first.';
      const now = new Date().toISOString();
      if (n) store.patch('notes', n.id, { regarding, text, updatedAt: now });
      else store.add('notes', { id: uid(), regarding, text, createdAt: now, updatedAt: now });
      toast('Note saved');
      return undefined;
    },
  });
}

registerFixer('note', noteDialog);
