// Sorting transactions into categories: your rules, your history, and built-in store keywords.

// Built-in keywords for common stores. Matched against the start of words in the description.
// Only categories that exist are used, so renamed or removed categories are skipped.
const KEYWORDS = {
  gas: ['shell', 'chevron', 'exxon', 'mobil', 'bp ', 'arco', 'texaco', 'sunoco', 'marathon', 'speedway', 'valero', 'circle k', 'quiktrip', 'qt ', 'wawa', 'sheetz', 'casey', 'pilot', 'loves', "love's", 'racetrac', 'murphy', '7-eleven', 'costco gas', 'sam\'s club fuel'],
  groceries: ['kroger', 'walmart', 'wal-mart', 'aldi', 'publix', 'safeway', 'albertsons', 'whole foods', 'trader joe', 'h-e-b', 'heb ', 'meijer', 'food lion', 'giant', 'stop & shop', 'wegmans', 'winco', 'sprouts', 'harris teeter', 'hy-vee', 'save a lot', 'costco', 'sam\'s club', 'food 4 less', 'ralphs', 'fred meyer', 'smiths', 'grocery', 'market'],
  'food-out': ['mcdonald', 'starbucks', 'chipotle', 'taco bell', 'wendy', 'burger king', 'subway', 'chick-fil-a', 'chickfila', 'dunkin', 'domino', 'pizza', 'panera', 'sonic', 'arby', 'kfc', 'popeyes', 'five guys', 'panda express', 'jimmy john', 'jersey mike', 'dutch bros', 'doordash', 'uber eats', 'ubereats', 'grubhub', 'restaurant', 'cafe', 'coffee', 'grill', 'diner', 'bar & grill', 'taqueria', 'sushi', 'bbq'],
  activities: ['amc', 'regal', 'cinemark', 'theater', 'theatre', 'ticketmaster', 'stubhub', 'eventbrite', 'bowling', 'museum', 'zoo', 'park ', 'golf', 'arcade', 'steam games', 'playstation', 'xbox', 'nintendo'],
  personal: ['target', 'amazon', 'amzn', 'cvs', 'walgreens', 'rite aid', 'ulta', 'sephora', 'tj maxx', 'marshalls', 'ross', 'old navy', 'kohl', 'macy', 'dollar tree', 'dollar general', 'family dollar', 'five below', 'bath & body', 'great clips', 'salon'],
  'work-supplies': ['office depot', 'officemax', 'staples', 'best buy', 'micro center'],
  subscriptions: ['netflix', 'spotify', 'hulu', 'disney+', 'disney plus', 'hbo', 'max.com', 'paramount', 'peacock', 'apple.com/bill', 'google storage', 'google one', 'youtube premium', 'audible', 'crunch fitness', 'planet fitness', 'patreon'],
  bills: ['electric', 'energy', 'water', 'utility', 'utilities', 'comcast', 'xfinity', 'spectrum', 'verizon', 't-mobile', 'at&t', 'att ', 'insurance', 'geico', 'progressive', 'state farm', 'allstate', 'rent'],
};

const norm = (v) => ` ${String(v || '').toLowerCase().replace(/\s+/g, ' ').trim()} `;

// Rule text is a store name; it matches when the description contains it (case ignored).
export function ruleFor(s, payee) {
  const p = norm(payee);
  return (s.categoryRules || [])
    .filter((r) => r.match && p.includes(` ${r.match.toLowerCase().trim()}`) && s.categories.some((c) => c.id === r.category))
    .sort((a, b) => b.match.length - a.match.length)[0] || null;
}

export function keywordFor(s, text) {
  const p = norm(text);
  for (const [cat, words] of Object.entries(KEYWORDS)) {
    if (!s.categories.some((c) => c.id === cat && !c.archived)) continue;
    if (words.some((w) => p.includes(` ${w}`))) return cat;
  }
  return null;
}

function fromHistory(s, payee, type) {
  const name = String(payee || '').toLowerCase();
  if (!name) return null;
  const list = [...s.transactions].reverse().filter((t) => t.type === type && t.payee && !t.review);
  return list.find((t) => t.payee.toLowerCase() === name)
    || list.find((t) => {
      const p = t.payee.toLowerCase();
      return p.length >= 4 && (name.startsWith(p) || p.startsWith(name));
    })
    || null;
}

// Best category for an expense, and how sure the app is: 'rule' and 'history' are sure;
// 'keyword' and 'none' get a "Check this" tag.
export function guessCategory(s, payee, raw = '') {
  const rule = ruleFor(s, payee) || ruleFor(s, raw);
  if (rule) return { category: rule.category, guess: 'rule' };
  const prev = fromHistory(s, payee, 'expense');
  if (prev?.category) return { category: prev.category, guess: 'history' };
  const kw = keywordFor(s, payee) || keywordFor(s, raw);
  if (kw) return { category: kw, guess: 'keyword' };
  return { category: 'other', guess: 'none' };
}

// Zelle deposits say what they were for: "kids" is Babysitting; food, groceries or a grocery store is Grocery Money.
// Whole words only, and without list words that are also people's names ("Smiths") or too general ("market").
const FOOD_WORDS = ['food', 'grocery', 'groceries', ...KEYWORDS.groceries.filter((w) => !['smiths', 'market', 'grocery'].includes(w))].map((w) => w.trim());
const ZELLE_RULES = [
  { words: ['kids', 'kid'], source: /babysit/i },
  { words: FOOD_WORDS, source: /grocer/i },
];
export function zelleSource(s, ...texts) {
  const text = texts.filter(Boolean).join(' ').toLowerCase().replace(/\u2019/g, "'");
  if (!/zelle/.test(text)) return null;
  const has = (w) => new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}('?s)?($|[^a-z])`).test(text);
  const rule = ZELLE_RULES.find((r) => r.words.some(has));
  return rule ? (s.incomeSources || []).find((x) => rule.source.test(x.name))?.id || null : null;
}

export function guessSource(s, payee, raw = '') {
  const zelle = zelleSource(s, payee, raw);
  if (zelle) return { source: zelle, guess: 'history' };
  const prev = fromHistory(s, payee, 'income');
  return { source: prev?.source || null, guess: prev ? 'history' : 'none' };
}

export const isUnsure = (t) => t.guess === 'keyword' || t.guess === 'none';

// An expense's category parts: its split, or the whole amount in its one category.
export function expenseParts(t) {
  if (t.type !== 'income' && Array.isArray(t.splits) && t.splits.length > 1) return t.splits.map((p) => ({ category: p.category || 'other', amount: Number(p.amount) || 0 }));
  return [{ category: t.category || 'other', amount: t.amount }];
}

// Group name for a payee: "Amazon Mktplace" and "Amazon" fall together under the first word or two.
export function storeKey(payee) {
  const words = String(payee || '').toLowerCase().replace(/[^a-z0-9&' ]/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return '(no name)';
  return words[0].length <= 3 && words[1] ? `${words[0]} ${words[1]}` : words[0];
}

export const toReview = (s) => (s.imports || []).filter((t) => t.review);

// The name you chose for a store, if you renamed it ("Amzn Mktp" -> "Amazon").
export function renamedPayee(s, name) {
  const key = String(name || '').trim().toLowerCase();
  const r = key && (s.payeeNames || []).find((x) => x.from === key);
  return r ? r.to : name;
}

// Store name for display: "Amazon.com" -> "Amazon", "Walmart.com Purchase" -> "Walmart Purchase".
export function storeName(name) {
  const out = String(name || '').replace(/\.com\b/gi, '').replace(/\s{2,}/g, ' ').trim();
  return out || String(name || '').trim();
}

// Switch a transaction between withdrawal (expense) and deposit (income), with a fresh
// category or income source guess. Any split goes, since it belonged to the old direction.
export function setDirection(s, t, type) {
  if (t.type === type) return;
  const g = type === 'expense' ? guessCategory(s, t.payee) : guessSource(s, t.payee);
  Object.assign(t, {
    type,
    category: type === 'expense' ? g.category : null,
    source: type === 'income' ? g.source : null,
    guess: g.guess, splits: null, debtId: null,
    recurringId: null, dueDate: null, cardId: null, debtFromLink: false,
  });
}
