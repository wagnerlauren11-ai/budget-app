// Import transactions from a bank or card statement: a PDF statement, a CSV download, or a
// photo/screenshot. Everything happens on the device: the file is read in the browser and never
// uploaded. The file is kept on the device (js/filestore.js) so it can be viewed or rescanned.
import { openDialog } from './dialog.js';
import { uid, escapeHtml, money, toast } from './utils.js';
import { options } from './ui.js';
import { parseDate } from './finance.js';
import { guessCategory, guessSource, storeName, renamedPayee } from './categorize.js';
import { readStatementPdf, pdfRows } from './pdfimport.js';
import { readStatementImage } from './ocrimport.js';
import { autoLink } from './paylink.js';
import { saveFile, getFile } from './filestore.js';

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
  desc: [/^original description$/i, /^(transaction )?(description|payee|merchant|name|memo|details)$/i, /desc|payee|merchant|details|memo|name/i],
  amount: [/^amount$/i, /amount/i],
  debit: [/^(debit|withdrawals?|money out|charges?)$/i, /debit|withdraw/i],
  credit: [/^(credit|deposits?|money in|payments?)$/i, /credit|deposit/i],
};
// A column of categories or account names is never the description.
const NOT_DESC = /categor|type|account|status|bank|institution/i;
function findCol(headers, key, exclude = []) {
  for (const re of GUESS[key]) {
    const i = headers.findIndex((h, idx) => !exclude.includes(idx) && re.test(h) && (key !== 'desc' || !NOT_DESC.test(h)));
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
  const existing = [...s.transactions, ...(s.imports || [])];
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
    const dup = existing.some((t) => (t.accountId === accountId || t.toAccountId === accountId)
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

// A row from buildRows as a transaction waiting in Review.
function newImport(x, accountId, fileId, now) {
  return {
    id: uid(), type: x.type, amount: x.amount, date: x.date, accountId,
    payee: x.payee, raw: x.raw, note: '', category: x.category, source: x.source,
    toAccountId: null, debtId: null, goalId: null, recurringId: null, dueDate: null,
    imported: true, fileId, review: true, guess: x.guess, createdAt: now,
  };
}

// ---------- Reading a file ----------
export function fileKind(file) {
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') return 'pdf';
  if (/^image\//.test(file.type) || /\.(jpe?g|png|heic|heif|webp|gif|bmp)$/i.test(file.name)) return 'image';
  return 'csv';
}

// { kind, headers, cols, flip, rows (CSV) or parsed (PDF/photo) }
export async function readBankFile(file, isCredit) {
  const kind = fileKind(file);
  if (kind !== 'csv') {
    let parsed;
    try {
      parsed = kind === 'pdf' ? await readStatementPdf(await file.arrayBuffer()) : await readStatementImage(file);
    } catch (err) {
      if (err?.name === 'PasswordException') throw new Error('This PDF is password protected. Download it again without a password, or use the CSV download.');
      if (/^(This PDF|No text|The photo reader)/.test(err?.message || '')) throw err;
      throw new Error(kind === 'pdf' ? 'That PDF could not be read. Try the CSV download from your bank instead.' : 'That photo could not be read. Try a sharper picture or a screenshot.');
    }
    return { kind, parsed, headers: ['Date', 'Description', 'Amount'], cols: { ...PDF_COLS }, flip: false };
  }
  const all = parseCSV(await file.text());
  // Some banks put a few lines of account info above the header row.
  const hIdx = Math.max(0, all.findIndex((r) => r.some((x) => /date/i.test(x)) && r.length >= 3));
  const headers = all[hIdx] || [];
  const rows = all.slice(hIdx + 1);
  const cols = guessColumns(headers);
  let flip = false;
  // A file that prints "+" on money in uses signs the plain way: "-" out, "+" in.
  const plusSigns = cols.amount >= 0 && rows.some((r) => /^\s*\+/.test(r[cols.amount] || ''));
  // Otherwise guess: if most amounts are positive on a card, purchases are positive.
  if (cols.amount >= 0 && !plusSigns) {
    const nums = rows.map((r) => parseAmount(r[cols.amount])).filter((x) => x);
    const pos = nums.filter((x) => x > 0).length;
    flip = isCredit ? pos >= nums.length / 2 : pos > nums.length * 0.8;
  }
  return { kind, headers, rows, cols, flip };
}

const rowsOf = (prep, isCredit) => (prep.parsed ? pdfRows(prep.parsed, isCredit) : prep.rows);
const isCreditAcct = (s, id) => s.accounts.find((a) => a.id === id)?.type === 'credit';

// ---------- Rescanning a saved file ----------
// Removes every transaction that came from the file and reads it again; they all go back to Review.
// keep: start each one with the name, category and split chosen before (same date and amount).
// Otherwise a category you picked before is still suggested (Pre-selected), for you to confirm.
export async function rescanFile(store, fileId, keep) {
  const s = store.state;
  const rec = s.bankFiles.find((f) => f.id === fileId);
  const saved = rec && await getFile(rec.id);
  if (!saved) throw new Error('This file isn\'t saved on this device. Attach it again first.');
  const file = new File([saved.blob], saved.name || rec.name, { type: saved.type || '' });
  const isCredit = isCreditAcct(s, rec.accountId);
  const prep = await readBankFile(file, isCredit);
  const cols = prep.kind === 'csv' && rec.cols ? rec.cols : prep.cols;
  const flip = rec.flip ?? prep.flip;
  const mine = (t) => t.fileId === rec.id;
  const old = [...s.transactions, ...s.imports].filter(mine);
  const base = { ...s, transactions: s.transactions.filter((t) => !mine(t)), imports: s.imports.filter((t) => !mine(t)) };
  const items = buildRows(base, rowsOf(prep, isCredit), cols, rec.accountId, flip).filter((x) => x.include);
  const now = new Date().toISOString();
  store.update((d) => {
    d.transactions = d.transactions.filter((t) => !mine(t));
    d.imports = d.imports.filter((t) => !mine(t));
    const pool = [...old];
    for (const x of items) {
      const t = newImport(x, rec.accountId, rec.id, now);
      const same = pool.filter((o) => o.date === t.date && Math.abs(o.amount - t.amount) < 0.005);
      const o = same.find((y) => y.raw && y.raw === t.raw) || same.find((y) => y.type === t.type) || same[0];
      if (o) pool.splice(pool.indexOf(o), 1);
      const sameKind = o && (o.type === t.type || (o.type === 'transfer' && t.type === 'expense'));
      // Keep: everything chosen before. Start fresh: the category you picked is the Pre-selected suggestion.
      if (o && keep) t.payee = o.payee;
      const picked = o && (!o.review || o.guess === 'history'); // chosen by you, not a guess
      if (sameKind && (keep || picked)) {
        Object.assign(t, { category: o.category, source: o.source });
        if (keep) Object.assign(t, { splits: o.splits || null, note: o.note || '' });
        if (picked) t.guess = 'history';
        // The bill, subscription or debt it paid (an uploaded card payment is a transfer now).
        if (o.type === 'transfer' || o.cardId) Object.assign(t, { category: 'debt', cardId: o.cardId || o.toAccountId });
        else Object.assign(t, { recurringId: o.recurringId || null, dueDate: o.dueDate || null, debtId: o.debtId || null, debtFromLink: !!o.debtId });
      } else autoLink(d, t);
      d.imports.push(t);
    }
    const r = d.bankFiles.find((f) => f.id === rec.id);
    if (r) r.rescannedAt = now;
  });
  return items.length;
}

// Save a file for a bank file record (new imports, or attaching one to an earlier import).
export async function keepFile(store, fileId, file) {
  try {
    await saveFile(fileId, file);
    store.update((d) => {
      const r = d.bankFiles.find((f) => f.id === fileId);
      if (r) Object.assign(r, { saved: true, name: r.saved ? r.name : file.name || r.name, kind: fileKind(file) });
    });
    return true;
  } catch (err) {
    console.error('Could not keep the file', err);
    return false;
  }
}

// ---------- Dialog ----------
export function openCsvImport(store, defaultAccountId) {
  const s = store.state;
  const accounts = s.accounts.filter((a) => !a.archived);
  if (!accounts.length) {
    toast('Add an account first (Money › Accounts)');
    return;
  }
  const st = { prep: null, file: null, rows: [], headers: [], cols: null, items: [], flip: false };

  openDialog({
    title: 'Import from bank file',
    submitLabel: 'Import',
    body: `
      <p class="muted small">Choose a statement (PDF), a CSV download from your bank or card website, or a photo or screenshot of a statement. The file stays on this device.</p>
      <label class="field">Account
        <select name="accountId">${options(accounts, defaultAccountId || accounts[0].id)}</select>
      </label>
      <label class="field">Bank statement (PDF, CSV or photo)
        <input name="file" type="file" accept=".pdf,application/pdf,.csv,text/csv,text/plain,image/*">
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
        if (st.prep.parsed) {
          mapping.innerHTML = `
            <p class="muted small">Read from a ${st.prep.kind === 'pdf' ? 'PDF statement' : 'photo'}. Check the list below; untick anything that isn't a real transaction.</p>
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
        if (!st.prep) return;
        st.rows = rowsOf(st.prep, isCreditAcct(store.state, el.accountId.value));
        st.items = buildRows(store.state, st.rows, st.cols, el.accountId.value, st.flip);
        renderPreview();
      };

      const renderPreview = () => {
        if (!st.items.length) {
          preview.innerHTML = st.prep.parsed
            ? `<p class="muted">No transactions found in this ${st.prep.kind === 'pdf' ? 'PDF' : 'photo'}. Try the CSV download from your bank instead.</p>`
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
        st.prep = null;
        st.file = null;
        st.rows = [];
        st.items = [];
        mapping.hidden = true;
        const kind = fileKind(file);
        preview.innerHTML = kind === 'csv' ? '' : `<p class="muted">${kind === 'pdf' ? 'Reading statement…' : 'Reading photo… this can take up to a minute.'}</p>`;
        try {
          st.prep = await readBankFile(file, isCreditAcct(store.state, el.accountId.value));
        } catch (err) {
          preview.innerHTML = `<p class="muted">${escapeHtml(err.message)}</p>`;
          return;
        }
        st.file = file;
        st.headers = st.prep.headers;
        st.cols = st.prep.cols;
        st.flip = st.prep.flip;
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
      const chosen = st.items.filter((x) => x.include);
      if (!st.file) return 'Choose a statement file first.';
      if (!chosen.length) return 'Tick at least one transaction to import.';
      const now = new Date().toISOString();
      const fileId = uid();
      store.update((d) => {
        d.bankFiles.push({
          id: fileId, name: st.file.name || 'Bank file', kind: st.prep.kind, accountId,
          cols: { ...st.cols }, flip: st.flip, saved: false, importedAt: now,
        });
        for (const x of [...chosen].sort((a, b) => a.date.localeCompare(b.date))) {
          const t = newImport(x, accountId, fileId, now);
          autoLink(d, t);
          d.imports.push(t);
        }
      });
      keepFile(store, fileId, st.file);
      toast(`Imported ${chosen.length} transaction${chosen.length === 1 ? '' : 's'}. Now check their categories.`);
      setTimeout(() => { location.hash = '#/money/review'; }, 50);
      return undefined;
    },
  });
}
