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
      else { cur = { page: p, y: it.y, h: it.h, parts: [it] }; lines.push(cur); }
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
        const per = it.s.length ? it.w / it.s.length : 0;
        const x = it.x + (m.index + m[0].length / 2) * per;
        tokens.push({ t: m[0], x, l: it.x + m.index * per, r: it.x + (m.index + m[0].length) * per });
      }
    }
    // top: distance down the page, so lines can be matched with the ones just above and below.
    return { page: l.page, top: -l.y, h: l.h || 10, tokens, text: tokens.map((t) => t.t).join(' ') };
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
  const lines = await readLines(buffer);
  return { ...parseStatementLines(lines), lines };
}

// lines: [{ tokens: [{ t: word, x }], text }] from a PDF or a photo.
export function parseStatementLines(lines, emptyMessage = 'This PDF has no readable text (it may be a scanned picture). Choose it as a photo instead, or use the CSV download.') {
  if (!lines.some((l) => l.tokens.length)) throw new Error(emptyMessage);
  const end = statementEnd(lines);
  const entries = [];
  let section = 0;
  let cols = null; // { inX, outX } from a header row like "Deposits  Withdrawals  Balance"
  let prevBal = null;
  const info = lines.map((l) => ({ date: leadingDate(l.tokens), amounts: trailingAmounts(l.tokens).amounts.length }));
  let catL = null; // left edge of a "Category" column, from a header row

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const { tokens, text } = line;
    const { amounts, end: amtStart } = trailingAmounts(tokens);
    const date = info[i].date;

    if (isHeaderRow(line)) {
      const cat = tokens.find((t) => /^categor/i.test(t.t));
      catL = cat ? (cat.l ?? cat.x) : null;
    }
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
    const full = fullDescription(lines, info, i, start, amtStart, catL);
    const desc = full.text;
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
      date: isoDate(y, date.mo, date.d), desc, amount: amt.n, tail: full.tail, without: full.without, colL: full.colL,
      balSign, colSign, section, neg: amt.neg, plus: amt.plus, cr: amt.cr,
    });
  }
  dropAlignedTails(entries);
  return { entries, hasNegatives: entries.some((e) => e.neg), hasPlus: entries.some((e) => e.plus) };
}

// ---------- The whole description, exactly as printed ----------
const HEADER_WORD = /^(description|details|transaction|merchant|payee|memo)s?:?$/i;
function isHeaderRow(line) {
  return line.tokens.length <= 12 && line.tokens.some((t) => /^date:?$/i.test(t.t)) && line.tokens.some((t) => HEADER_WORD.test(t.t) || /^amount:?$/i.test(t.t));
}
const leftOf = (t) => t.l ?? t.x;
const rightOf = (t) => t.r ?? t.x;

// The description of the transaction on line i, as the statement prints it. A description can wrap
// onto lines just above or below the line with the date and amount; those are joined in. A separate
// "Category" column (from the header, or set apart to the right of the wrapped text) is left out.
function fullDescription(lines, info, i, start, amtStart, catL) {
  const line = lines[i];
  const dateRight = rightOf(line.tokens[start - 1]);
  const amtLeft = leftOf(line.tokens[amtStart] || { x: Infinity });
  let own = line.tokens.slice(start, amtStart);
  const gap = (line.h || 10) * 1.9;
  // from: the line it would join on to (the date line, or the wrapped line next to it).
  const belongs = (j, from) => {
    const l = lines[j];
    if (!l || l.page !== line.page || l.top == null || line.top == null) return false;
    if (info[j].date || info[j].amounts || !l.tokens.length || isHeaderRow(l) || SKIP.test(l.text)) return false;
    if (l.tokens.length <= 3 && (IN_WORDS.test(l.text) || OUT_WORDS.test(l.text))) return false; // a section heading
    if (Math.abs(l.top - from.top) > gap) return false;
    if (l.tokens.some((t) => leftOf(t) < dateRight - 2 || rightOf(t) > amtLeft + 2)) return false;
    // Closer to another transaction's line? Then it's that one's.
    for (const k of [j - 1, j + 1]) {
      if (k === i || !lines[k] || !info[k].date || lines[k].page !== line.page) continue;
      if (Math.abs(lines[k].top - l.top) < Math.abs(line.top - l.top)) return false;
    }
    return true;
  };
  const above = [];
  for (let j = i - 1; j >= Math.max(0, i - 4) && belongs(j, above[0] || line); j--) above.unshift(lines[j]);
  const below = [];
  for (let j = i + 1; j <= Math.min(lines.length - 1, i + 4) && belongs(j, below[below.length - 1] || line); j++) below.push(lines[j]);
  const extra = [...above, ...below].flatMap((l) => l.tokens);
  if (catL != null) own = own.filter((t) => leftOf(t) < catL - 2);
  let colL = null;
  if (catL == null && extra.length) {
    // Words on the date line set well apart to the right of the wrapped text are another column.
    const right = Math.max(...extra.map(rightOf));
    const kept = own.filter((t) => leftOf(t) <= right + 15);
    if (kept.length < own.length) { colL = leftOf(own[kept.length]); own = kept; }
  }
  // A short run of words after a wide gap on the date line may be another column (like a category).
  // It's dropped later if other transactions have one starting at the same place.
  let tail = null;
  const wide = Math.max(20, (line.h || 10) * 2);
  for (let k = 1; k < own.length; k++) {
    if (leftOf(own[k]) - rightOf(own[k - 1]) > wide && own.length - k <= 3) { tail = { l: leftOf(own[k]), n: own.length - k }; break; }
  }
  const words = [...above.flatMap((l) => l.tokens), ...own, ...below.flatMap((l) => l.tokens)].map((t) => t.t);
  const all = words.length ? words : line.tokens.slice(start, amtStart).map((t) => t.t);
  const ownEnd = above.reduce((a, l) => a + l.tokens.length, 0) + own.length;
  return { text: all.join(' ').trim(), tail, colL, without: tail ? [...all.slice(0, ownEnd - tail.n), ...all.slice(ownEnd)].join(' ').trim() : null };
}

// Drop a trailing column (see fullDescription) when other transactions have one starting at the same place.
function dropAlignedTails(entries) {
  const cols = entries.map((e) => (e.colL != null ? e.colL : e.tail ? e.tail.l : null));
  entries.forEach((e, n) => {
    if (!e.tail || !e.without) return;
    if (cols.some((c, m) => m !== n && c != null && Math.abs(c - e.tail.l) < 4)) e.desc = e.without;
  });
  for (const e of entries) { delete e.tail; delete e.without; delete e.colL; }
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

// ---------- Reading a "Descriptions only" file (cross-referencing) ----------
// Apps like Zelle list activity loosely: the name and amount on one line, the date (or "Today")
// on the line above or below, a memo on another line. Each amount becomes one entry; the date is
// the nearest one in its block, and the description is the rest of the block's words.
const MONEY = /^[-–−+]?\$[-–−+]?\d{1,3}(,?\d{3})*(\.\d{2})?$|^[-–−+]?\d{1,3}(,?\d{3})*\.\d{2}$/;
const STATUS = /^(completed?|sent|received|pending|delivered|processing|paid|requested|cancell?ed|failed|•|·|-|–)$/i;

function findDate(tokens, now) {
  for (let k = 0; k < tokens.length; k++) {
    const w = tokens[k].t.replace(/[,·•]$/, '');
    if (/^today$/i.test(w)) return { iso: isoOf(now), at: k, used: 1 };
    if (/^yesterday$/i.test(w)) return { iso: isoOf(new Date(now.getTime() - 86400000)), at: k, used: 1 };
    const d = leadingDate(tokens.map((t) => ({ ...t, t: t.t.replace(/[·•]$/, '') })), k);
    if (d) {
      let y = d.y;
      if (y == null) {
        y = now.getFullYear();
        if (new Date(y, d.mo - 1, d.d) > new Date(now.getTime() + 2 * 86400000)) y -= 1;
      }
      return { iso: isoDate(y, d.mo, d.d), at: k, used: d.used };
    }
  }
  return null;
}
const isoOf = (d) => isoDate(d.getFullYear(), d.getMonth() + 1, d.getDate());

export function parseReferenceLines(lines, now = new Date()) {
  const end = statementEnd(lines);
  const ref = end > now ? end : now;
  const info = lines.map((l) => {
    const amt = l.tokens.findIndex((t) => MONEY.test(t.t));
    return { amt, date: findDate(l.tokens, ref) };
  });
  const amtLines = info.map((x, i) => (x.amt >= 0 ? i : -1)).filter((i) => i >= 0);
  // Entries are set apart by bigger gaps between lines (or by a page change). Within a run of lines,
  // each line belongs to the amount line above it (lines before the first one go with the first).
  const gaps = lines.slice(1).map((l, i) => (l.page === lines[i].page && l.top != null && lines[i].top != null ? l.top - lines[i].top : Infinity));
  const finite = gaps.filter((g) => Number.isFinite(g) && g > 0).sort((x, y) => x - y);
  const typical = finite.length ? finite[Math.floor(finite.length / 2)] : Infinity;
  const owner = lines.map(() => -1);
  let run = [];
  const close = () => {
    const amts = run.filter((i) => info[i].amt >= 0);
    if (amts.length) {
      for (const i of run) {
        const above = amts.filter((a) => a <= i);
        owner[i] = above.length ? above[above.length - 1] : amts[0];
      }
    }
    run = [];
  };
  lines.forEach((_, i) => {
    if (i > 0 && gaps[i - 1] > typical * 1.5) close();
    run.push(i);
  });
  close();
  const entries = [];
  for (const a of amtLines) {
    const block = lines.map((l, i) => i).filter((i) => owner[i] === a);
    let date = info[a].date;
    if (!date) {
      const near = block.filter((i) => info[i].date).sort((x, y) => Math.abs(x - a) - Math.abs(y - a))[0];
      date = near != null ? info[near].date : null;
      if (!date) { // a date heading further up, like "Dec 3, 2026"
        for (let i = a - 1; i >= 0 && !date; i--) if (info[i].date && info[i].amt < 0 && lines[i].tokens.length <= 4) date = info[i].date;
      }
    }
    if (!date) continue;
    const words = [];
    for (const i of block) {
      const toks = lines[i].tokens;
      const d = info[i].date;
      toks.forEach((t, k) => {
        if (i === a && k === info[a].amt) return;
        if (d && k >= d.at && k < d.at + d.used) return;
        if (STATUS.test(t.t) || /^[$\-–−+·•]$/.test(t.t)) return;
        words.push(t.t);
      });
    }
    const t = lines[a].tokens[info[a].amt].t;
    const v = amountValue(t);
    const desc = words.join(' ').replace(/\s+/g, ' ').trim();
    if (!desc || !v.n) continue;
    entries.push({ date: date.iso, desc, amount: v.n, neg: v.neg, plus: v.plus });
  }
  return entries;
}
