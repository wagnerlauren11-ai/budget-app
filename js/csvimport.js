// Import transactions from a bank or card statement: a PDF statement or a CSV download.
// Everything happens on the device: the file is read in the browser and never uploaded.
import { openDialog } from './dialog.js';
import { uid, escapeHtml, money, toast } from './utils.js';
import { options } from './ui.js';
import { parseDate } from './finance.js';
import { guessCategory, guessSource, storeName, renamedPayee, setDirection } from './categorize.js';
import { readStatementPdf, pdfRows } from './pdfimport.js';

const PDF_COLS = { date: 0, desc: 1, amount: 2, debit: -1, credit: -1 };

// ---------- CSV parsing ----------
export function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows.map((r) => r.map((x) => x.trim()));
}

// Dates: 2026-12-10, 12/10/2026, 12/10/26, 12-10-2026, Dec 10, 2026
export function parseAnyDate(v) {
  if (!v) return null;
  v = v.trim();
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = v.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (m) {
    let y = +m[3];
    if (y < 100) y += 2000;
    return iso(y, +m[1], +m[2]);
  }
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : iso(d.getFullYear(), d.getMonth() + 1, d.getDate());
}
function iso(y, mo, d) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// Amounts: -12.34, (12.34), $1,234.56, 12.34 CR
export function parseAmount(v) {
  if (v == null) return null;
  let s = String(v).trim();
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/\bCR$/i.test(s)) { s = s.replace(/\s*CR$/i, ''); }
  if (s.includes('-')) neg = !neg;
  s = s.replace(/[^0-9.]/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

// ---------- Column detection ----------
const GUESS = {
  date: [/^(transaction |trans\.? |posted |post |posting )?date$/i, /date/i],
  desc: [/^(description|payee|merchant|name|memo|details)$/i, /desc|payee|merchant|name/i],
  amount: [/^amount$/i, /amount/i],
  debit: [/^(debit|withdrawals?|money out|charges?)$/i, /debit|withdraw/i],
  credit: [/^(credit|deposits?|money in|payments?)$/i, /credit|deposit/i],
};
function findCol(headers, key, exclude = []) {
  for (const re of GUESS[key]) {
    const i = headers.findIndex((h, idx) => !exclude.includes(idx) && re.test(h));
    if (i >= 0) return i;
  }
  return -1;
}
export function guessColumns(headers) {
  const date = findCol(headers, 'date');
  const desc = findCol(headers, 'desc', [date]);
  const amount = findCol(headers, 'amount', [date, desc]);
  const debit = amount >= 0 ? -1 : findCol(headers, 'debit', [date, desc]);
  const credit = amount >= 0 ? -1 : findCol(headers, 'credit', [date, desc, debit]);
  return { date, desc, amount, debit, credit };
}

// Tidy a bank description: "POS DEBIT  TST* JOE'S CAFE #1234 SEATTLE" -> "Joe's Cafe"
export function cleanPayee(v) {
  let s = (v || '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(pos|debit card|debit|purchase|recurring|ach|card) (purchase |debit |payment )?/i, '');
  s = s.replace(/^(tst|sq|sp|pp|paypal)\s?\*\s?/i, '');
  s = s.replace(/\s+#?\d{3,}.*$/, '');
  s = s.replace(/^([A-Za-z][\w.&' -]{2,})\*\S*$/, '$1'); // AMAZON.COM*AB12 -> AMAZON.COM
  s = s.trim();
  if (s && s === s.toUpperCase()) s = s.toLowerCase().replace(/(^|[\s\-/&])([a-z])/g, (_, a, c) => a + c.toUpperCase());
  return storeName(s.slice(0, 80) || (v || '').trim().slice(0, 80));
}

// ---------- Turning rows into transactions ----------
// flip: true when spending shows as a positive number (most credit card downloads).
export function buildRows(s, rows, cols, accountId, flip) {
  const acct = s.accounts.find((a) => a.id === accountId);
  const isCredit = acct?.type === 'credit';
  const out = [];
  for (const r of rows) {
    const date = parseAnyDate(r[cols.date]);
    let amt;
    if (cols.amount >= 0) {
      amt = parseAmount(r[cols.amount]);
      if (amt != null && flip) amt = -amt;
    } else {
      const d = parseAmount(r[cols.debit]);
      const c = parseAmount(r[cols.credit]);
      amt = (c ? Math.abs(c) : 0) - (d ? Math.abs(d) : 0);
      if (!d && !c) amt = null;
    }
    if (!date || amt == null || amt === 0) continue;
    const raw = r[cols.desc] || '';
    const payee = renamedPayee(s, cleanPayee(raw));
    const type = amt < 0 ? 'expense' : 'income';
    const amount = Math.round(Math.abs(amt) * 100) / 100;
    const g = type === 'expense' ? guessCategory(s, payee, raw) : guessSource(s, payee);
    const dup = s.transactions.some((t) => (t.accountId === accountId || t.toAccountId === accountId)
      && Math.abs(t.amount - amount) < 0.005
      && Math.abs(parseDate(t.date) - parseDate(date)) <= 3 * 86400000);
    // Money coming onto a credit card is usually a payment you already logged as a transfer.
    const cardPayment = isCredit && type === 'income';
    out.push({
      date, amount, type, payee, raw,
      category: type === 'expense' ? g.category : null,
      source: type === 'income' ? g.source : null,
      guess: g.guess,
      dup, cardPayment,
      include: !dup && !cardPayment,
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}


// ---------- Fixing earlier imports ----------
// Transactions already imported from this statement whose money in / money out is the wrong way round.
export function directionFixes(s, items, accountId) {
  const pool = items.map((x) => ({ ...x, used: false }));
  const out = [];
  for (const t of s.transactions) {
    if (!t.imported || t.accountId !== accountId || (t.type !== 'expense' && t.type !== 'income')) continue;
    const same = pool.filter((x) => !x.used && x.date === t.date && Math.abs(x.amount - t.amount) < 0.005);
    if (!same.length) continue;
    const x = same.find((y) => y.payee.toLowerCase() === String(t.payee || '').toLowerCase()) || same[0];
    x.used = true;
    if (x.type !== t.type) out.push({ t, type: x.type });
  }
  return out.sort((a, b) => b.t.date.localeCompare(a.t.date));
}

// ---------- Dialog ----------
// fix: true re-reads a statement that was already imported and corrects money in vs. money out.
export function openCsvImport(store, defaultAccountId, { fix = false } = {}) {
  const s = store.state;
  const accounts = s.accounts.filter((a) => !a.archived);
  if (!accounts.length) {
    toast('Add an account first (Money › Accounts)');
    return;
  }
  const st = { rows: [], headers: [], cols: null, items: [], flip: false, pdf: null, fixes: [] };

  openDialog({
    title: fix ? 'Fix money in and out' : 'Import from bank file',
    submitLabel: fix ? 'Fix' : 'Import',
    body: `
      <p class="muted small">${fix
        ? 'Choose the account and the same statement you imported before. Anything from it that was filed the wrong way (a withdrawal as a deposit, or the other way round) is corrected and sent back to Review. "-" means money out, "+" means money in.'
        : 'Download a statement (PDF) or a CSV file from your bank or card website, then choose it here. The file stays on this device.'}</p>
      <label class="field">Account
        <select name="accountId">${options(accounts, defaultAccountId || accounts[0].id)}</select>
      </label>
      <label class="field">Bank statement (PDF or CSV)
        <input name="file" type="file" accept=".pdf,application/pdf,.csv,text/csv,text/plain">
      </label>
      <div data-mapping hidden></div>
      <div data-preview></div>`,
    onOpen(form) {
      const el = form.elements;
      const mapping = form.querySelector('[data-mapping]');
      const preview = form.querySelector('[data-preview]');

      const colSelect = (name, label, val, optional) => `
        <label class="field">${label}
          <select name="${name}">
            ${optional ? `<option value="-1" ${val < 0 ? 'selected' : ''}>(none)</option>` : ''}
            ${st.headers.map((h, i) => `<option value="${i}" ${i === val ? 'selected' : ''}>${escapeHtml(h || `Column ${i + 1}`)}</option>`).join('')}
          </select>
        </label>`;

      const renderMapping = () => {
        const c = st.cols;
        mapping.hidden = false;
        if (st.pdf) {
          mapping.innerHTML = `
            <p class="muted small">Read from a PDF statement. Check the list below; untick anything that isn't a real transaction.</p>
            <label class="check"><input type="checkbox" name="flip" ${st.flip ? 'checked' : ''}> Money in and money out are swapped</label>`;
          return;
        }
        mapping.innerHTML = `
          <details class="csv-cols" ${c.date < 0 || c.desc < 0 || (c.amount < 0 && c.debit < 0 && c.credit < 0) ? 'open' : ''}>
            <summary>Columns in this file</summary>
            <div class="csv-col-grid">
              ${colSelect('cDate', 'Date', c.date)}
              ${colSelect('cDesc', 'Description', c.desc)}
              ${colSelect('cAmount', 'Amount', c.amount, true)}
              ${colSelect('cDebit', 'Money out (if separate)', c.debit, true)}
              ${colSelect('cCredit', 'Money in (if separate)', c.credit, true)}
            </div>
          </details>
          ${c.amount >= 0 ? `
          <label class="check"><input type="checkbox" name="flip" ${st.flip ? 'checked' : ''}> Purchases show as positive numbers in this file</label>` : ''}`;
      };

      const recompute = () => {
        if (!st.cols) return;
        if (st.pdf) {
          const acct = store.state.accounts.find((a) => a.id === el.accountId.value);
          st.rows = pdfRows(st.pdf, acct?.type === 'credit');
        }
        st.items = buildRows(store.state, st.rows, st.cols, el.accountId.value, st.flip);
        renderPreview();
      };

      const renderPreview = () => {
        if (fix && st.items.length) {
          st.fixes = directionFixes(store.state, st.items, el.accountId.value);
          preview.innerHTML = !st.fixes.length
            ? '<p class="muted">Everything already imported from this statement is filed the right way. Nothing to fix.</p>'
            : `
            <div class="csv-summary"><strong>${st.fixes.length} to fix</strong></div>
            <div class="csv-list">
              ${st.fixes.map((f) => `
                <div class="csv-row">
                  <div class="csv-main">
                    <div class="csv-top">
                      <span class="entry-title">${escapeHtml(f.t.payee || 'No description')}</span>
                      <span class="amt ${f.type === 'income' ? 'in' : ''}">${f.type === 'income' ? '+' : '&minus;'}${money(f.t.amount)}</span>
                    </div>
                    <div class="csv-sub muted small">
                      ${parseDate(f.t.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                      · ${f.type === 'income' ? 'Withdrawal → Deposit' : 'Deposit → Withdrawal'}
                    </div>
                  </div>
                </div>`).join('')}
            </div>`;
          return;
        }
        if (!st.items.length) {
          preview.innerHTML = st.pdf
            ? '<p class="muted">No transactions found in this PDF. Try the CSV download from your bank instead.</p>'
            : '<p class="muted">No transactions found. Check the columns above.</p>';
          return;
        }
        const n = st.items.filter((x) => x.include).length;
        preview.innerHTML = `
          <div class="csv-summary">
            <strong>${n} of ${st.items.length} selected</strong>
            <span class="muted small">Unticked: already in the app or card payments. You'll check categories on the next screen.</span>
          </div>
          <div class="csv-list">
            ${st.items.map((x, i) => `
              <div class="csv-row ${x.include ? '' : 'off'}">
                <input type="checkbox" data-i="${i}" ${x.include ? 'checked' : ''} aria-label="Import ${escapeHtml(x.payee)}">
                <div class="csv-main">
                  <div class="csv-top">
                    <span class="entry-title">${escapeHtml(x.payee)}</span>
                    <span class="amt ${x.type === 'income' ? 'in' : ''}">${x.type === 'income' ? '+' : '&minus;'}${money(x.amount)}</span>
                  </div>
                  <div class="csv-sub muted small">
                    ${parseDate(x.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                    ${x.dup ? ' · <span class="chip warn">Looks already added</span>' : ''}
                    ${x.cardPayment ? ' · <span class="chip neutral">Card payment or refund</span>' : ''}
                  </div>
                </div>
              </div>`).join('')}
          </div>`;
      };

      el.file.addEventListener('change', async () => {
        const file = el.file.files[0];
        if (!file) return;
        st.pdf = null;
        st.flip = false;
        if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
          mapping.hidden = true;
          preview.innerHTML = '<p class="muted">Reading statement…</p>';
          try {
            st.pdf = await readStatementPdf(await file.arrayBuffer());
          } catch (err) {
            st.cols = null;
            st.rows = [];
            st.items = [];
            preview.innerHTML = `<p class="muted">${escapeHtml(err?.name === 'PasswordException'
              ? 'This PDF is password protected. Download it again without a password, or use the CSV download.'
              : err?.message?.startsWith('This PDF') ? err.message : 'That PDF could not be read. Try the CSV download from your bank instead.')}</p>`;
            return;
          }
          st.headers = ['Date', 'Description', 'Amount'];
          st.cols = { ...PDF_COLS };
          renderMapping();
          recompute();
          return;
        }
        const all = parseCSV(await file.text());
        // Some banks put a few lines of account info above the header row.
        const hIdx = Math.max(0, all.findIndex((r) => r.some((x) => /date/i.test(x)) && r.length >= 3));
        st.headers = all[hIdx] || [];
        st.rows = all.slice(hIdx + 1);
        st.cols = guessColumns(st.headers);
        // Guess the sign: if most amounts are positive on a card, purchases are positive.
        // A file that prints "+" on money in uses signs the plain way: "-" out, "+" in.
        const plusSigns = st.cols.amount >= 0 && st.rows.some((r) => /^\s*\+/.test(r[st.cols.amount] || ''));
        if (st.cols.amount >= 0 && !plusSigns) {
          const nums = st.rows.map((r) => parseAmount(r[st.cols.amount])).filter((x) => x);
          const pos = nums.filter((x) => x > 0).length;
          const acct = store.state.accounts.find((a) => a.id === el.accountId.value);
          st.flip = acct?.type === 'credit' ? pos >= nums.length / 2 : pos > nums.length * 0.8;
        }
        renderMapping();
        recompute();
      });

      form.addEventListener('change', (e) => {
        const t = e.target;
        if (t.name === 'accountId') recompute();
        else if (t.name === 'flip') { st.flip = t.checked; recompute(); }
        else if (/^c(Date|Desc|Amount|Debit|Credit)$/.test(t.name)) {
          const key = { cDate: 'date', cDesc: 'desc', cAmount: 'amount', cDebit: 'debit', cCredit: 'credit' }[t.name];
          st.cols[key] = Number(t.value);
          renderMapping();
          recompute();
        } else if (t.dataset.i != null) {
          st.items[+t.dataset.i].include = t.checked;
          renderPreview();
        }
      });
    },
    onSubmit(form) {
      const accountId = form.elements.accountId.value;
      if (fix) {
        if (!st.rows.length) return 'Choose a statement file first.';
        if (!st.fixes.length) return undefined;
        const n = st.fixes.length;
        store.update((d) => {
          for (const f of st.fixes) {
            const t = d.transactions.find((x) => x.id === f.t.id);
            if (!t) continue;
            setDirection(d, t, f.type);
            t.review = true;
          }
        });
        toast(`Fixed ${n} transaction${n === 1 ? '' : 's'}. Check their categories in Review.`);
        setTimeout(() => { location.hash = '#/money/review'; }, 50);
        return undefined;
      }
      const chosen = st.items.filter((x) => x.include);
      if (!st.rows.length) return 'Choose a statement file first.';
      if (!chosen.length) return 'Tick at least one transaction to import.';
      const now = new Date().toISOString();
      store.update((d) => {
        for (const x of chosen) {
          d.transactions.push({
            id: uid(), type: x.type, amount: x.amount, date: x.date, accountId,
            payee: x.payee, note: '', category: x.category, source: x.source,
            toAccountId: null, debtId: null, goalId: null, recurringId: null, dueDate: null,
            imported: true, review: true, guess: x.guess, createdAt: now,
          });
        }
      });
      toast(`Imported ${chosen.length} transaction${chosen.length === 1 ? '' : 's'}. Now check their categories.`);
      setTimeout(() => { location.hash = '#/money/review'; }, 50);
      return undefined;
    },
  });
}
