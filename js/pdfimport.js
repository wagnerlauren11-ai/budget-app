// Read transactions out of a bank or card statement PDF.
// Everything happens on the device: pdf.js (js/vendor) reads the text in the browser.
// Statements differ from bank to bank, so this looks for lines that start with a date
// and end with an amount, then works out money in vs. out from (in order):
// the "+" or "-" printed before the amount ("-" = money out, "+" = money in), then the running
// balance, the column the amount sits in, the section heading.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const AMOUNT = /^\(?[-–−+]?\$?[-–−+]?\d{1,3}(,?\d{3})*\.\d{2}\)?(-|CR)?$/i;
const SHORT_DATE = /^(\d{1,2})[/-](\d{1,2})([/-](\d{2,4}))?$/;
const SKIP = /\b(beginning|ending|opening|closing|previous|new|starting|daily|statement|average) balance\b|^total\b|\btotals?\b.*\bfor (this|the) period\b|minimum payment|payment due/i;
const START_BAL = /\b(beginning|opening|previous|starting) balance\b/i;
const IN_WORDS = /deposit|addition|credits?\b|money in|incoming/i;
const OUT_WORDS = /withdrawal|subtraction|debits?\b|purchase|charges|checks? paid|fees\b|money out|cash advance|outgoing/i;

// ---------- Text from the PDF, as lines of positioned words ----------
async function readLines(buffer) {
  const pdfjs = await import('./vendor/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
  const task = pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false });
  const doc = await task.promise;
  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const { items } = await page.getTextContent();
    const parts = items
      .filter((i) => i.str && i.str.trim())
      .map((i) => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width || 0, h: Math.abs(i.transform[3]) || i.height || 10 }))
      .sort((a, b) => b.y - a.y || a.x - b.x);
    let cur = null;
    for (const it of parts) {
      if (cur && Math.abs(cur.y - it.y) <= Math.max(2, it.h * 0.4)) cur.parts.push(it);
      else { cur = { page: p, y: it.y, parts: [it] }; lines.push(cur); }
    }
  }
  await task.destroy();
  return lines.map((l) => {
    const tokens = [];
    for (const it of l.parts.sort((a, b) => a.x - b.x)) {
      const re = /\S+/g;
      let m;
      while ((m = re.exec(it.s))) {
        // Rough x of each word inside a text run, so amounts can be matched to columns.
        const x = it.x + (it.s.length ? (m.index + m[0].length / 2) / it.s.length : 0) * it.w;
        tokens.push({ t: m[0], x });
      }
    }
    return { page: l.page, tokens, text: tokens.map((t) => t.t).join(' ') };
  });
}

// ---------- Pieces of a line ----------
function amountValue(t) {
  const neg = /^\(.*\)$/.test(t) || /[-–−]/.test(t);
  const plus = !neg && /\+/.test(t);
  const cr = /CR$/i.test(t);
  const n = Number(t.replace(/CR$/i, '').replace(/[^0-9.]/g, ''));
  return { n, neg, plus, cr };
}

// Words at the end of the line that are amounts: [..., amount, balance]
function trailingAmounts(tokens) {
  const out = [];
  let i = tokens.length - 1;
  while (i >= 0) {
    let t = tokens[i].t;
    let x = tokens[i].x;
    if (/^CR$/i.test(t) && i > 0 && AMOUNT.test(tokens[i - 1].t)) { i--; t = tokens[i].t + 'CR'; x = tokens[i].x; }
    if (!AMOUNT.test(t)) break;
    // "$ 12.00", "- 12.00" or "+ $12.00" split into two words
    if (i > 0 && /^([-–−+]\$?|\$)$/.test(tokens[i - 1].t)) { i--; t = tokens[i].t + t; }
    out.unshift({ ...amountValue(t), x });
    i--;
  }
  return { amounts: out, end: i + 1 };
}

// A date at the start of the line: 12/03, 12/03/26, 12-03-2026, Dec 3, Dec 03,
function leadingDate(tokens, from = 0) {
  const a = tokens[from]?.t;
  if (!a) return null;
  let m = a.match(SHORT_DATE);
  if (m) {
    const mo = +m[1];
    const d = +m[2];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    let y = m[4] ? +m[4] : null;
    if (y != null && y < 100) y += 2000;
    return { mo, d, y, used: 1 };
  }
  const mi = MONTHS.indexOf(a.slice(0, 3).toLowerCase());
  m = tokens[from + 1]?.t.match(/^(\d{1,2}),?$/);
  if (mi >= 0 && /^[A-Za-z]{3,9}\.?$/.test(a) && m) {
    const y = tokens[from + 2]?.t.match(/^(\d{4})$/);
    return { mo: mi + 1, d: +m[1], y: y ? +y[1] : null, used: y ? 3 : 2 };
  }
  return null;
}

// The latest full date (with a year) printed anywhere: about the statement's end date.
function statementEnd(lines) {
  let best = null;
  const consider = (y, mo, d) => {
    if (y < 100) y += 2000;
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return;
    const t = new Date(y, mo - 1, d);
    if (!best || t > best) best = t;
  };
  for (const { text } of lines) {
    for (const m of text.matchAll(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})\b/g)) consider(+m[3], +m[1], +m[2]);
    for (const m of text.matchAll(/\b([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})\b/g)) {
      const mi = MONTHS.indexOf(m[1].toLowerCase());
      if (mi >= 0) consider(+m[3], mi + 1, +m[2]);
    }
  }
  return best || new Date();
}

function isoDate(y, mo, d) {
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// ---------- Reading the statement ----------
// Returns { entries, hasNegatives } where each entry has a sign hint (+1 in, -1 out, 0 unknown).
export async function readStatementPdf(buffer) {
  return parseStatementLines(await readLines(buffer));
}

// lines: [{ tokens: [{ t: word, x }], text }] from a PDF or a photo.
export function parseStatementLines(lines, emptyMessage = 'This PDF has no readable text (it may be a scanned picture). Choose it as a photo instead, or use the CSV download.') {
  if (!lines.some((l) => l.tokens.length)) throw new Error(emptyMessage);
  const end = statementEnd(lines);
  const entries = [];
  let section = 0;
  let cols = null; // { inX, outX } from a header row like "Deposits  Withdrawals  Balance"
  let prevBal = null;

  for (const line of lines) {
    const { tokens, text } = line;
    const { amounts, end: amtStart } = trailingAmounts(tokens);
    const date = leadingDate(tokens);

    if (!date) {
      if (START_BAL.test(text) && amounts.length) prevBal = amounts[amounts.length - 1];
      if (!amounts.length && tokens.length <= 10 && !/[.:]$/.test(text)) {
        const inTok = tokens.find((t) => IN_WORDS.test(t.t));
        const outTok = tokens.find((t) => OUT_WORDS.test(t.t));
        if (inTok && outTok) cols = { inX: inTok.x, outX: outTok.x };
        else if (IN_WORDS.test(text) && !OUT_WORDS.test(text)) section = 1;
        else if (OUT_WORDS.test(text) && !IN_WORDS.test(text)) section = -1;
      }
      continue;
    }
    if (!amounts.length) continue;

    // Some cards print two dates (transaction and posting): skip the second one.
    let start = date.used;
    const second = leadingDate(tokens, start);
    if (second) start += second.used;
    const desc = tokens.slice(start, amtStart).map((t) => t.t).join(' ').trim();
    if (!desc) continue;
    if (SKIP.test(desc)) {
      if (START_BAL.test(desc)) prevBal = amounts[amounts.length - 1];
      continue;
    }

    let y = date.y;
    if (y == null) {
      y = end.getFullYear();
      if (new Date(y, date.mo - 1, date.d) - end > 7 * 86400000) y--;
    }

    const amt = amounts.length >= 2 ? amounts[amounts.length - 2] : amounts[0];
    const bal = amounts.length >= 2 ? amounts[amounts.length - 1] : null;
    let balSign = 0;
    if (bal && prevBal) {
      const diff = (bal.neg ? -bal.n : bal.n) - (prevBal.neg ? -prevBal.n : prevBal.n);
      if (Math.abs(Math.abs(diff) - amt.n) < 0.011) balSign = Math.sign(diff);
    }
    if (bal) prevBal = bal;
    let colSign = 0;
    if (cols && Math.abs(cols.inX - cols.outX) > 20) colSign = Math.abs(amt.x - cols.inX) < Math.abs(amt.x - cols.outX) ? 1 : -1;

    entries.push({
      date: isoDate(y, date.mo, date.d), desc, amount: amt.n,
      balSign, colSign, section, neg: amt.neg, plus: amt.plus, cr: amt.cr,
    });
  }
  return { entries, hasNegatives: entries.some((e) => e.neg), hasPlus: entries.some((e) => e.plus) };
}

// Turn the entries into rows the CSV importer understands: [date, description, signed amount].
// Negative = money out. A running balance goes up with spending on a card, so its sign flips.
// A printed sign always wins: "-" is money taken out of the account, "+" is money put in.
// (On a card statement that never prints "+", a "-" is a payment or refund, so it's read as before.)
export function pdfRows(parsed, isCredit) {
  const signsMean = !isCredit || parsed.hasPlus;
  return parsed.entries.map((e) => {
    let sign;
    if (signsMean && e.neg) sign = -1;
    else if (signsMean && e.plus) sign = 1;
    else if (e.balSign) sign = isCredit ? -e.balSign : e.balSign;
    else if (e.colSign) sign = e.colSign;
    else if (e.section) sign = e.section;
    else if (e.cr) sign = 1;
    else if (e.neg) sign = isCredit ? 1 : -1;
    else sign = isCredit || !parsed.hasNegatives ? -1 : 1;
    return [e.date, e.desc, String(sign * e.amount)];
  });
}
