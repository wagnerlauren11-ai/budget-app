// Import transactions from a bank or card statement: a PDF statement, a CSV download, or a
// photo/screenshot. Everything happens on the device: the file is read in the browser and never
// uploaded. The file is kept on the device (js/filestore.js) so it can be viewed or rescanned.
import { openDialog } from './dialog.js';
import { uid, escapeHtml, money, toast } from './utils.js';
import { shortDate } from './dates.js';
import { options } from './ui.js';
import { parseDate } from './finance.js';
import { guessCategory, guessSource, storeName, renamedPayee, ruleFor } from './categorize.js';
import { readStatementPdf, pdfRows, parseReferenceLines } from './pdfimport.js';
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
    let payee = renamedPayee(s, cleanPayee(raw));
    const type = amt < 0 ? 'expense' : 'income';
    // A saved rule can also carry the name you want shown for that store.
    const nameRule = type === 'expense' ? (ruleFor(s, payee) || ruleFor(s, raw)) : null;
    if (nameRule?.name) payee = nameRule.name;
    const amount = Math.round(Math.abs(amt) * 100) / 100;
    const g = type === 'expense' ? guessCategory(s, payee, raw) : guessSource(s, payee, raw);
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
  if (rec?.role === 'ref') throw new Error('This file only adds descriptions, so there is nothing to rescan.');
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
      // A description another file filled in (cross-referencing) stays with the transaction.
      const ref = o?.refDesc ? o : null;
      if (ref) Object.assign(t, { refDesc: ref.refDesc, refFileId: ref.refFileId || null, refCheck: !!ref.refCheck });
      if (o && keep) t.payee = o.payee;
      const picked = o && (!o.review || o.guess === 'history'); // chosen by you, not a guess
      if (sameKind && (keep || picked)) {
        if (ref && !keep) t.payee = renamedPayee(d, cleanPayee(ref.refDesc));
        Object.assign(t, { category: o.category, source: o.source });
        if (keep) Object.assign(t, { splits: o.splits || null });
        if (picked) t.guess = 'history';
        // The bill, subscription or debt it paid (an uploaded card payment is a transfer now).
        if (o.type === 'transfer' || o.cardId) Object.assign(t, { category: 'debt', cardId: o.cardId || o.toAccountId });
        else Object.assign(t, { recurringId: o.recurringId || null, rentMonth: o.rentMonth || null, dueDate: o.dueDate || null, dueDates: o.dueDates || null, debtId: o.debtId || null, debtFromLink: !!o.debtId });
      } else if (ref) applyRef(d, t, ref.refDesc, ref.refFileId, ref.refCheck);
      else autoLink(d, t);
      if (o && o.note) t.note = o.note; // notes you wrote stay after a rescan
      // A name you changed yourself stays after a rescan, whichever way you rescan.
      if (o && o.raw && o.payee && o.payee !== renamedPayee(d, cleanPayee(o.raw))) t.payee = o.payee;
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

// ---------- Cross-referencing ----------
// A second document (like a Zelle activity screenshot) can fill in descriptions for a statement's
// lines that don't say much ("Transfer from Zelle"). Same amount, dates up to 3 days apart.
// Transfer-looking lines are matched first; any other line only when no transfer line fits.
export const TRANSFER_WORDS = /zelle|transfer|xfer|venmo|cash ?app|paypal|apple ?cash|p2p/i;
const DAY = 86400000;

export function crossReference(txItems, refItems) {
  const pairs = [];
  refItems.forEach((r, ri) => txItems.forEach((x, xi) => {
    if (Math.abs(x.amount - r.amount) >= 0.005) return;
    const days = Math.abs(parseDate(x.date) - parseDate(r.date)) / DAY;
    if (days > 3.5) return;
    const transfer = TRANSFER_WORDS.test(x.raw || x.payee || '');
    pairs.push({ ri, xi, transfer, days, sameType: x.type === r.type });
  }));
  pairs.sort((a, b) => (b.transfer - a.transfer) || (a.days - b.days) || (b.sameType - a.sameType));
  const usedR = new Set();
  const usedX = new Set();
  const matches = [];
  for (const m of pairs) {
    if (usedR.has(m.ri) || usedX.has(m.xi)) continue;
    usedR.add(m.ri); usedX.add(m.xi);
    matches.push(m);
  }
  return { matches, unmatched: refItems.filter((_, ri) => !usedR.has(ri)) };
}

// The lines of a "Descriptions only" file: for a PDF or photo, read loosely (an app's activity list
// isn't laid out like a statement); whichever way finds more lines wins.
function refLines(f) {
  const strict = f.items.map((x) => ({ date: x.date, amount: x.amount, type: x.type, raw: x.raw || x.payee }));
  if (!f.prep.parsed?.lines) return strict;
  const loose = parseReferenceLines(f.prep.parsed.lines).map((e) => ({ date: e.date, amount: e.amount, type: e.neg ? 'expense' : 'income', raw: e.desc }));
  return loose.length > strict.length ? loose : strict;
}

// Where a cross-referenced description came from, for the label in Review.
export function refLabel(t) {
  const m = (t.raw || '').match(/zelle|venmo|cash ?app|paypal|apple ?cash/i);
  return m ? m[0].toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : 'Other file';
}

// ---------- Dialog ----------
// Several files can be imported at once, each into its own account. With two or more, the app asks
// whether to cross-reference them: each file is then "Transactions" or "Descriptions only".
export function openCsvImport(store, defaultAccountId) {
  const s = store.state;
  const accounts = s.accounts.filter((a) => !a.archived);
  if (!accounts.length) {
    toast('Add an account first (Money › Accounts)');
    return;
  }
  // files: { file, kind, prep, err, accountId, role ('tx' | 'ref'), cols, flip, items, open }
  const st = { files: [], xref: null, unmatched: new Map() };
  const ACCEPT = '.pdf,application/pdf,.csv,text/csv,text/plain,image/*';
  const dateLabel = (d) => shortDate(d);

  openDialog({
    title: 'Import from bank file',
    submitLabel: 'Import',
    body: `
      <p class="muted small">Choose one or more files: PDF statements, CSV downloads from your bank or card website, or photos and screenshots. You can mix types. The files stay on this device.</p>
      <label class="field">Account
        <select name="accountId">${options(accounts, defaultAccountId || accounts[0].id)}</select>
      </label>
      <label class="field">Files (PDF, CSV or photo)
        <input name="file" type="file" multiple accept="${ACCEPT}">
      </label>
      <div data-xref hidden></div>
      <div data-files></div>`,
    onOpen(form) {
      const el = form.elements;
      const xrefBox = form.querySelector('[data-xref]');
      const filesBox = form.querySelector('[data-files]');
      const usable = () => st.files.filter((f) => f.prep);
      // One file can be "Descriptions only" too: it fills in transactions already in the app.
      const crossing = () => st.xref === true && usable().length >= 1;
      const roleOf = (f) => (!crossing() ? 'tx' : usable().length === 1 ? 'ref' : f.role);

      const colSelect = (f, n, key, label, optional) => `
        <label class="field">${label}
          <select data-col="${key}" data-f="${n}">
            ${optional ? `<option value="-1" ${f.cols[key] < 0 ? 'selected' : ''}>(none)</option>` : ''}
            ${f.prep.headers.map((h, i) => `<option value="${i}" ${i === f.cols[key] ? 'selected' : ''}>${escapeHtml(h || `Column ${i + 1}`)}</option>`).join('')}
          </select>
        </label>`;

      // Rows of every file, then the descriptions from "Descriptions only" files.
      const recompute = () => {
        for (const f of usable()) {
          f.items = buildRows(store.state, rowsOf(f.prep, isCreditAcct(store.state, f.accountId)), f.cols, f.accountId, f.flip);
          for (const x of f.items) { delete x.refDesc; delete x.refCheck; delete x.refFrom; }
        }
        st.unmatched = new Map();
        st.existing = [];
        if (crossing()) {
          const tx = usable().filter((f) => roleOf(f) === 'tx');
          // New lines being imported, then transactions already in the app (waiting or uploaded)
          // that don't have a description from another file yet.
          const app = [...store.state.imports, ...store.state.transactions]
            .filter((t) => !t.refDesc && t.type !== 'transfer')
            .map((t) => ({ date: t.date, amount: t.amount, type: t.type, raw: t.raw || t.payee, existing: t }));
          const all = [...tx.flatMap((f) => f.items.filter((x) => x.include)), ...app];
          for (const r of usable().filter((f) => roleOf(f) === 'ref')) {
            const lines = refLines(r);
            const free = all.filter((x) => !x.refDesc);
            const { matches, unmatched } = crossReference(free, lines);
            for (const m of matches) {
              const x = free[m.xi];
              x.refDesc = lines[m.ri].raw;
              x.refFrom = r;
              x.refCheck = !m.transfer;
              lines[m.ri].matched = x;
            }
            r.refLines = lines;
            st.unmatched.set(r, unmatched);
          }
          st.existing = app.filter((x) => x.refDesc);
        }
        render();
      };

      const fileCard = (f, n) => {
        const kindName = { pdf: 'PDF statement', csv: 'CSV file', image: 'Photo' }[f.kind];
        const head = `
          <div class="xf-head">
            <span><strong>${escapeHtml(f.file.name || 'File')}</strong><span class="muted small block">${kindName}</span></span>
            <button type="button" class="btn-link" data-remove="${n}">Remove</button>
          </div>`;
        if (!f.prep) return `<div class="xf-card">${head}<p class="muted small">${f.err ? escapeHtml(f.err) : f.kind === 'image' ? 'Reading photo… this can take up to a minute.' : 'Reading…'}</p></div>`;
        const role = roleOf(f);
        const roleField = crossing() && usable().length >= 2 ? `
          <div class="segmented full" role="radiogroup" aria-label="What this file is for">
            ${[['tx', 'Transactions'], ['ref', 'Descriptions only']].map(([v, label]) => `<label class="seg-radio"><input type="radio" name="role-${n}" data-role="${n}" value="${v}" ${f.role === v ? 'checked' : ''}><span>${label}</span></label>`).join('')}
          </div>` : '';
        if (role === 'ref') {
          const lines = f.refLines || [];
          const found = lines.filter((x) => x.matched).length;
          const inApp = lines.filter((x) => x.matched?.existing).length;
          return `<div class="xf-card">${head}${roleField}
            ${!lines.length ? '<p class="chip warn">No lines with a date and amount were found in this file.</p>'
              : `<p class="muted small">${found} of ${lines.length} line${lines.length === 1 ? '' : 's'} matched a transaction${inApp ? ` (${inApp} already in the app)` : ''}. Nothing from this file is added on its own.</p>
            ${!found ? '<p class="chip warn">Nothing matched. Matches need the same amount, up to 3 days apart. Check the dates and amounts read below.</p>' : ''}
            <details class="csv-cols" ${!found ? 'open' : ''}><summary>What was read (${lines.length} line${lines.length === 1 ? '' : 's'})</summary>
              <div class="csv-list">${lines.map((x) => `<div class="csv-row ${x.matched ? '' : 'off'}"><div class="csv-main"><div class="csv-top"><span class="entry-title">${escapeHtml(x.raw)}</span><span class="amt">${money(x.amount)}</span></div><div class="csv-sub muted small">${dateLabel(x.date)} · ${x.matched ? `matched: ${escapeHtml(x.matched.raw || x.matched.payee || '')}${x.matched.existing ? ' (already in the app)' : ''}` : 'no match, not added'}</div></div></div>`).join('')}</div>
            </details>`}
          </div>`;
        }
        const c = f.cols;
        const mapping = f.prep.parsed ? `
            <label class="check"><input type="checkbox" data-flip="${n}" ${f.flip ? 'checked' : ''}> Money in and money out are swapped</label>` : `
          <details class="csv-cols" ${c.date < 0 || c.desc < 0 || (c.amount < 0 && c.debit < 0 && c.credit < 0) ? 'open' : ''}>
            <summary>Columns in this file</summary>
            <div class="csv-col-grid">
              ${colSelect(f, n, 'date', 'Date')}
              ${colSelect(f, n, 'desc', 'Description')}
              ${colSelect(f, n, 'amount', 'Amount', true)}
              ${colSelect(f, n, 'debit', 'Money out (if separate)', true)}
              ${colSelect(f, n, 'credit', 'Money in (if separate)', true)}
            </div>
          </details>
          ${c.amount >= 0 ? `<label class="check"><input type="checkbox" data-flip="${n}" ${f.flip ? 'checked' : ''}> Purchases show as positive numbers in this file</label>` : ''}`;
        const sel = f.items.filter((x) => x.include).length;
        const list = !f.items.length
          ? `<p class="muted small">${f.prep.parsed ? `No transactions found in this ${f.kind === 'pdf' ? 'PDF' : 'photo'}. Try the CSV download from your bank instead.` : 'No transactions found. Check the columns above.'}</p>`
          : `<details class="csv-cols" data-open="${n}" ${f.open || st.files.length === 1 ? 'open' : ''}>
              <summary>${sel} of ${f.items.length} selected</summary>
              <span class="muted small">Unticked: already in the app or card payments. You'll check categories on the next screen.</span>
              <div class="csv-list">
                ${f.items.map((x, i) => `
                  <div class="csv-row ${x.include ? '' : 'off'}">
                    <input type="checkbox" data-f="${n}" data-i="${i}" ${x.include ? 'checked' : ''} aria-label="Import ${escapeHtml(x.payee)}">
                    <div class="csv-main">
                      <div class="csv-top">
                        <span class="entry-title">${escapeHtml(x.raw || x.payee)}</span>
                        <span class="amt ${x.type === 'income' ? 'in' : ''}">${x.type === 'income' ? '+' : '&minus;'}${money(x.amount)}</span>
                      </div>
                      ${x.refDesc ? `<span class="raw-desc small">${escapeHtml(refLabel(x))}: ${escapeHtml(x.refDesc)}</span>` : ''}
                      <div class="csv-sub muted small">
                        ${dateLabel(x.date)}
                        ${x.dup ? ' · <span class="chip warn">Looks already added</span>' : ''}
                        ${x.cardPayment ? ' · <span class="chip neutral">Card payment or refund</span>' : ''}
                        ${x.refDesc && x.refCheck ? ' · <span class="chip warn">Check this match</span>' : ''}
                      </div>
                    </div>
                  </div>`).join('')}
              </div>
            </details>`;
        return `<div class="xf-card">${head}${roleField}
          ${st.files.length > 1 ? `<label class="field">Account<select data-acct="${n}">${options(accounts, f.accountId)}</select></label>` : ''}
          ${f.prep.parsed ? `<p class="muted small">Read from a ${f.kind === 'pdf' ? 'PDF statement' : 'photo'}. Untick anything that isn't a real transaction.</p>` : ''}
          ${mapping}${list}</div>`;
      };

      const render = () => {
        const many = usable().length >= 2;
        xrefBox.hidden = !usable().length;
        if (usable().length === 1) {
          xrefBox.innerHTML = `
            <label class="check"><input type="checkbox" name="xrefOne" ${st.xref ? 'checked' : ''}> Descriptions only: use this file to add descriptions to transactions already in the app (like a Zelle screenshot)</label>`;
        }
        if (many) {
          xrefBox.innerHTML = `
            <div class="xf-ask">
              <strong>Cross-reference these files?</strong>
              <span class="muted small">One file can fill in descriptions for another, like a Zelle screenshot for statement lines that only say "Transfer from Zelle". Lines are matched by amount, up to 3 days apart.</span>
              <label class="check"><input type="radio" name="xref" value="1" ${st.xref === true ? 'checked' : ''}> Yes, cross-reference them</label>
              <label class="check"><input type="radio" name="xref" value="0" ${st.xref === false ? 'checked' : ''}> No, import each one on its own</label>
            </div>`;
        }
        filesBox.innerHTML = st.files.map(fileCard).join('');
      };

      const addFiles = async (list) => {
        const added = [...list].map((file) => {
          const kind = fileKind(file);
          return { file, kind, prep: null, err: '', accountId: el.accountId.value, role: kind === 'image' ? 'ref' : 'tx', items: [], open: false };
        });
        st.files.push(...added);
        render();
        await Promise.all(added.map(async (f) => {
          try {
            f.prep = await readBankFile(f.file, isCreditAcct(store.state, f.accountId));
            f.cols = { ...f.prep.cols };
            f.flip = f.prep.flip;
          } catch (err) {
            f.err = err.message || 'This file could not be read.';
          }
          if (st.files.includes(f)) recompute();
        }));
      };

      el.file.addEventListener('change', () => {
        const list = el.file.files;
        if (list?.length) addFiles(list);
        el.file.value = ''; // so more files can be added, or the same one picked again
      });

      form.addEventListener('click', (e) => {
        const b = e.target.closest('[data-remove]');
        if (!b) return;
        st.files.splice(+b.dataset.remove, 1);
        recompute();
      });
      form.addEventListener('toggle', (e) => {
        const d = e.target;
        if (d.dataset?.open != null && st.files[+d.dataset.open]) st.files[+d.dataset.open].open = d.open;
      }, true);

      form.addEventListener('change', (e) => {
        const t = e.target;
        const f = st.files[+(t.dataset.f ?? t.dataset.acct ?? t.dataset.role ?? t.dataset.flip)];
        if (t.name === 'file') return;
        if (t.name === 'accountId') {
          // The top account is the default for every file (and for one file, its account).
          for (const x of st.files) if (st.files.length === 1 || !x.acctSet) x.accountId = t.value;
          recompute();
        } else if (t.name === 'xrefOne') { st.xref = t.checked; recompute(); }
        else if (t.name === 'xref') {
          st.xref = t.value === '1';
          const msg = form.querySelector('.form-error');
          if (msg) msg.textContent = '';
          recompute();
        }
        else if (t.dataset.acct != null) { f.accountId = t.value; f.acctSet = true; recompute(); }
        else if (t.dataset.role != null) { f.role = t.value; recompute(); }
        else if (t.dataset.flip != null) { f.flip = t.checked; recompute(); }
        else if (t.dataset.col) { f.cols[t.dataset.col] = Number(t.value); recompute(); }
        else if (t.dataset.i != null) { f.items[+t.dataset.i].include = t.checked; f.open = true; render(); }
      });
    },
    onSubmit() {
      const ready = st.files.filter((f) => f.prep);
      if (!st.files.length) return 'Choose a statement file first.';
      if (st.files.some((f) => !f.prep && !f.err)) return 'Still reading a file. Try again in a moment.';
      if (!ready.length) return 'None of these files could be read.';
      if (ready.length >= 2 && st.xref == null) return 'Choose whether to cross-reference these files.';
      const crossing = st.xref === true;
      const isRef = (f) => crossing && (ready.length === 1 || f.role === 'ref');
      const txFiles = ready.filter((f) => !isRef(f));
      const existing = crossing ? st.existing : [];
      const total = txFiles.reduce((n, f) => n + f.items.filter((x) => x.include).length, 0);
      if (!total && !existing.length) {
        if (crossing && !txFiles.length) return 'Nothing in this file matched a transaction, so there is nothing to add.';
        return 'Tick at least one transaction to import.';
      }
      const now = new Date().toISOString();
      const ids = new Map(ready.map((f) => [f, uid()]));
      store.update((d) => {
        for (const f of ready) {
          const ref = isRef(f);
          d.bankFiles.push({
            id: ids.get(f), name: f.file.name || 'Bank file', kind: f.prep.kind, accountId: ref ? null : f.accountId,
            role: ref ? 'ref' : 'tx', cols: { ...f.cols }, flip: f.flip, saved: false, importedAt: now,
          });
        }
        for (const f of txFiles) {
          for (const x of f.items.filter((y) => y.include).sort((a, b) => a.date.localeCompare(b.date))) {
            const t = newImport(x, f.accountId, ids.get(f), now);
            if (x.refDesc) applyRef(d, t, x.refDesc, ids.get(x.refFrom), x.refCheck);
            else autoLink(d, t);
            d.imports.push(t);
          }
        }
        // Transactions already in the app get the description too.
        for (const x of existing) {
          const t = d.imports.find((y) => y.id === x.existing.id) || d.transactions.find((y) => y.id === x.existing.id);
          if (!t) continue;
          if (t.review) applyRef(d, t, x.refDesc, ids.get(x.refFrom), x.refCheck);
          else Object.assign(t, { refDesc: x.refDesc, refFileId: ids.get(x.refFrom) || null, refCheck: !!x.refCheck });
        }
      });
      for (const f of ready) keepFile(store, ids.get(f), f.file);
      const extra = existing.length ? `${total ? ' ' : ''}Added descriptions to ${existing.length} transaction${existing.length === 1 ? '' : 's'} already in the app.` : '';
      toast(`${total ? `Imported ${total} transaction${total === 1 ? '' : 's'}. Now check their categories.` : ''}${extra}`);
      setTimeout(() => { location.hash = '#/money/review'; }, 50);
      return undefined;
    },
  });
}

// A description from a cross-referenced file: the name and category guess come from it.
function applyRef(d, t, refDesc, refFileId, refCheck) {
  Object.assign(t, { refDesc, refFileId: refFileId || null, refCheck: !!refCheck });
  t.payee = renamedPayee(d, cleanPayee(refDesc));
  const g = t.type === 'expense' ? guessCategory(d, t.payee, refDesc) : guessSource(d, t.payee, `${t.raw || ''} ${refDesc}`);
  if (t.type === 'expense') t.category = g.category; else t.source = g.source;
  t.guess = g.guess;
  autoLink(d, t);
}
