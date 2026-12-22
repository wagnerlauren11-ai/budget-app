// Earnings read from a picture of a pay page: only the date, time worked, pay rate and total earned.
// Descriptions are never kept. The picture is read on the device (ocrimport.js) and isn't saved.

export function fmtHours(h) {
  return `${(Math.round(h * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })} h`;
}

// Two entries with the same date, time, rate and total are the same entry.
export const entryKey = (e) => [e.date, Math.round((Number(e.hours) || 0) * 60), (Number(e.rate) || 0).toFixed(2), (Number(e.amount) || 0).toFixed(2)].join('|');

export function totals(entries, range) {
  let hours = 0;
  let earned = 0;
  for (const e of entries) {
    const d = new Date(`${e.date}T00:00`);
    if (d < range.start || d >= range.end) continue;
    hours += Number(e.hours) || 0;
    earned += Number(e.amount) || 0;
  }
  return { hours, earned };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// A pay rate is "$10.00/hr", or the amount in "1hr 21 mins at $10.00" when the "/hr" is too small to read.
const RATE = /(?:(?<=\b(?:m[il1]ns?|minutes?|h[re]s?|hours?)\.?\s+(?:at|@)\s+)[$S]\s?([\d,]+[. ]\d{2})(?:\s*\/\s*[a-z]+)?|\$\s?([\d,]+(?:\.\d{1,2})?)\s*(?:(?:\/|\||per |an )\s*(?:hours?|hrs?|hr|h|nr)\b|hourly\b))/gi;
const MONEY = /\$\s?([\d,]+(?:\.\d{2})?)/g;
const num = (t) => Number(String(t).replace(/,/g, '').replace(' ', '.')); // a faint decimal point reads as a space
const pad = (n) => String(n).padStart(2, '0');

// Where each match sits across the picture, from the words it covers.
function spans(line, regex) {
  let text = '';
  const at = line.tokens.map((w) => {
    const from = text ? text.length + 1 : 0;
    text += (text ? ' ' : '') + w.t;
    return { from, to: text.length, l: w.l, r: w.r };
  });
  return [...text.matchAll(regex)].map((m) => {
    const hit = at.filter((w) => w.to > m.index && w.from < m.index + m[0].length);
    return { value: num(m[1] ?? m[2]), l: Math.min(...hit.map((w) => w.l)), r: Math.max(...hit.map((w) => w.r)), from: m.index, to: m.index + m[0].length };
  });
}

function findDate(text, now) {
  const make = (m, d, y) => {
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    let year = y ? (y < 100 ? 2000 + y : y) : now.getFullYear();
    if (!y && new Date(year, m - 1, d) > now) year -= 1; // a month later than today was last year
    return `${year}-${pad(m)}-${pad(d)}`;
  };
  const ago = (days) => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days); return make(d.getMonth() + 1, d.getDate(), d.getFullYear()); };
  const name = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
  let m = text.match(new RegExp(`\\b${name}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s*(20\\d\\d))?`, 'i'));
  if (m) return make(MONTHS.indexOf(m[1].toLowerCase()) + 1, Number(m[2]), Number(m[3]) || 0);
  m = text.match(new RegExp(`\\b(\\d{1,2})\\s+${name}(?:\\s+(20\\d\\d))?`, 'i'));
  if (m) return make(MONTHS.indexOf(m[2].toLowerCase()) + 1, Number(m[1]), Number(m[3]) || 0);
  m = text.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/);
  if (m) return make(Number(m[1]), Number(m[2]), Number(m[3]) || 0);
  if (/\btoday\b/i.test(text)) return ago(0);
  if (/\byesterday\b/i.test(text)) return ago(1);
  return null;
}

// Hours written on a line ("1h 30m", "45 min", "2.5 hours", "1:30"), or null.
function findHours(text) {
  const t = text.replace(RATE, ' ').replace(MONEY, ' ')
    .replace(/\b[lITt|](?=\s?h(?:r|our|es))/g, '1').replace(/(\d)\s?hes\b/gi, '$1 hrs'); // common misreads of "1hr"
  let m = t.match(/\b(\d{1,3})\s*h(?:ours?|rs?)?\.?\s*(?:and\s*)?(\d{1,2})\s*m(?:in(?:ute)?s?)?\b/i);
  if (m) return Number(m[1]) + Number(m[2]) / 60;
  m = t.match(/\b(\d{1,3}(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/i);
  if (m) return Number(m[1]);
  m = t.match(/\b(\d{1,3})\s*(?:minutes?|mins?|m)\b/i);
  if (m) return Number(m[1]) / 60;
  m = t.match(/(?<![\d:])(\d{1,2}):([0-5]\d)(?::[0-5]\d)?(?![\d:])(?!\s*[ap]\.?m)/i);
  return m ? Number(m[1]) + Number(m[2]) / 60 : null;
}

// A date written as a month with the day under it, as in a calendar tile.
function stackedDate(line, next, now) {
  const month = line.text.match(/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?=\s|$)/i);
  const day = next?.text.match(/^(\d{1,2})(?=\s|$)/);
  return month && day ? findDate(`${month[1]} ${day[1]}`, now) : null;
}

// lines: [{ text, top, h, tokens: [{ t, l, r }] }], top to bottom.
export function parseEarnings(lines, now = new Date()) {
  const entries = [];
  const used = new Set();
  let date = null;
  let lastRate = -1; // line of the previous pay rate: where this entry's lines start
  lines.forEach((line, i) => {
    date = findDate(line.text, now) || stackedDate(line, lines[i + 1], now) || date;
    const rates = spans(line, RATE);
    if (!rates.length) return;
    for (const rate of rates) {
      // The total is the dollar amount directly above the pay rate.
      let total = null;
      for (let j = i - 1; j >= Math.max(0, i - 3) && !total; j--) {
        const above = lines[j];
        if (line.top - above.top > line.h * 5) break;
        const taken = spans(above, RATE);
        const reach = line.h * 1.5;
        const found = spans(above, MONEY)
          .filter((x) => !taken.some((r) => x.from < r.to && x.to > r.from))
          .filter((x) => x.l <= rate.r + reach && x.r >= rate.l - reach)
          .sort((a, b) => Math.abs((a.l + a.r) - (rate.l + rate.r)) - Math.abs((b.l + b.r) - (rate.l + rate.r)));
        const key = found[0] && `${j}:${found[0].from}`;
        if (found[0] && !used.has(key)) { total = found[0]; used.add(key); }
      }
      if (!total || !(total.value > 0) || !(rate.value > 0)) continue; // $0.00 is ignored
      // Time worked: the written time that fits this total at this rate, else worked out from them.
      let amount = total.value;
      // A decimal point can be lost ("$1350" for $13.50): the written time shows which it was.
      const written = findHours(lines[i].text);
      if (amount % 1 === 0 && written != null && !fits(written, amount / rate.value) && fits(written, amount / 100 / rate.value)) amount /= 100;
      const worked = amount / rate.value;
      let hours = null;
      for (let j = i; j <= i + 1 && j < lines.length; j++) if (hours == null) hours = fits(findHours(lines[j].text), worked);
      for (let j = i - 1; j > lastRate && j >= i - 5; j--) if (hours == null) hours = fits(findHours(lines[j].text), worked);
      entries.push({ date, hours: Math.round((hours ?? worked) * 60) / 60, rate: rate.value, amount });
    }
    lastRate = i;
  });
  return entries;
}

const fits = (h, worked) => (h != null && Math.abs(h - worked) <= Math.max(0.05, worked * 0.05) ? h : null);
