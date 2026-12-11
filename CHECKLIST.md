# Budget App — Project Checklist

Status key: `[ ]` to do · `[~]` in progress · `[x]` done (finished items move to **Completed** at the bottom)

**Approach:** a plain HTML/CSS/JavaScript web app (no build tools needed) that installs on your phone like an app, hosted free on GitHub Pages from your own repo. Your financial data stays on your device (browser storage), never in the GitHub repo, with download/restore backups.

**Live site:** https://wagnerlauren11-ai.github.io/budget-app/ · **To publish updates:** open GitHub Desktop and click **Push origin**

**Preview on this Mac:** run `python3 -m http.server 8765` in this folder, then open http://localhost:8765

---

## To Do

### Phase 3 — Accounts & transactions
- [ ] Add accounts: multiple debit/checking and credit cards (name, last 4 digits only, type)
- [ ] Enter an expense or deposit manually in a few taps (amount, account, category, date, note)
- [ ] Running balances update automatically for each account
- [ ] Credit cards: balance, limit, utilization %, statement & due dates
- [ ] Transfers / card payments between accounts (paying a card from checking)
- [ ] Categories with smart defaults (remembers category for repeat merchants)
- [ ] Transaction list with search and filters
- [ ] Spending charts: by category, by account, month over month
- [ ] Optional: import transactions from a bank CSV file

### Phase 4 — Monthly bills & due dates
- [ ] Recurring bills list (name, amount, due day, account it's paid from)
- [ ] Monthly overview: what's due, when, paid vs. unpaid
- [ ] Calendar view of due dates
- [ ] Mark a bill paid → automatically creates the expense transaction
- [ ] Upcoming/overdue alerts on the dashboard
- [ ] Optional: browser/phone notifications before due dates

### Phase 5 — Debt tracking & payoff
- [ ] Credit card debt pulled automatically from Phase 3 balances (APR, minimum payment)
- [ ] Other debts section: collections, car payment, tax dues, medical bills, other
- [ ] Each debt: balance, interest rate, minimum payment, due date, notes
- [ ] Log payments against a debt → balance updates automatically
- [ ] Payoff optimizer: highest interest rate first (avalanche), with snowball for comparison
- [ ] "Extra money per month" input → recommended payment for each debt
- [ ] Projected payoff date and total interest saved
- [ ] Debt-free timeline chart

### Phase 6 — Dashboard & automation
- [ ] Home dashboard: this month's earnings, spending, bills due, total debt
- [ ] Income from time tracking flows into budget totals
- [ ] Monthly summary (income vs. expenses vs. debt payments)
- [ ] Quick-add button for expenses from any screen

### Phase 7 — Polish & launch
- [ ] Mobile-friendly layout check on phone
- [ ] Test calculations (earnings, balances, interest, payoff math)
- [ ] Enter your real projects, accounts, bills, and debts
- [ ] Write a short README (how to use, how to back up)
- [ ] Final deploy and install on your phone

---

## Completed

### Planning
- [x] Create project checklist

### Phase 0 — Decisions & setup
- [x] Choose the tech stack: plain HTML/CSS/JS, no build step (Node isn't installed; this also means nothing to compile or maintain)
- [x] Decide where data lives: on-device only
- [x] Scaffold the project folder structure
- [x] Initialize git in this folder
- [x] Make it installable on phone/desktop (app manifest, icons, offline support)
- [x] Make the GitHub repo public (needed for free GitHub Pages; data never goes in the repo)
- [x] Create the GitHub repo (wagnerlauren11-ai/budget-app) and upload the code with GitHub Desktop
- [x] Turn on GitHub Pages — live at https://wagnerlauren11-ai.github.io/budget-app/
- [x] Make a QR code for the site (qr-code.png)
- [x] Install on iPhone home screen (through Chrome)

### Phase 1 — Foundation
- [x] Design the data model (projects, time entries, accounts, transactions, bills, debts)
- [x] Build the storage layer (automatic saving, stays in sync across open tabs)
- [x] App shell: navigation between Home, Time, Money, Bills, Debt and Settings (bottom tabs on phone, sidebar on desktop)
- [x] Settings page (currency, week start day, light/dark theme)
- [x] Backup: download all data to a file and restore it, with a reminder on Home when a backup is over a week old

### Phase 2 — Time tracking
- [x] Projects list with a pay rate for each project (add / edit / archive / delete)
- [x] Stopwatch: start, pause, resume, stop & save, discard — tied to a project
- [x] Stopwatch keeps running if the app is closed or the phone locks
- [x] Manual time entry (start & end with break, or total hours) and editing/deleting past entries; handles shifts past midnight
- [x] Automatic earnings per entry (hours × rate); changing a project's rate keeps past earnings unless you choose to update them
- [x] Totals: hours and earnings for today, this week, this month, this year
- [x] Hours by day of the week, with totals and averages
- [x] Charts: hours or earnings by day (week/month view) and by month (year view), split by project, tap a bar for details
- [x] Filters: week / month / year with previous/next, plus filter by project
- [x] Home page shows hours this week and earnings this month, and a banner while the stopwatch runs
