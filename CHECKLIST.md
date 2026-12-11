# Budget App — Project Checklist

Status key: `[ ]` to do · `[~]` in progress · `[x]` done (finished items move to **Completed** at the bottom)

**Approach:** a plain HTML/CSS/JavaScript web app (no build tools needed) that installs on your phone like an app, hosted free on GitHub Pages from your own repo. Your financial data stays on your device (browser storage), never in the GitHub repo, with download/restore backups.

**Live site:** https://wagnerlauren11-ai.github.io/budget-app/ · **To publish updates:** open GitHub Desktop and click **Push origin**

**Preview on this Mac:** run `python3 -m http.server 8765` in this folder, then open http://localhost:8765

---

## To Do

> Decisions from the spreadsheet review are saved in `REVIEW.md` (private, never uploaded). No dollar amounts are preloaded; you enter them in the app.

### Phase 2b — Earnings goal (additions to time tracking)
- [ ] Add Saturday as a week-start option (weeks run Saturday–Friday)
- [ ] Mark each project as "counts toward goal" or "extra money"
- [ ] Monthly earnings goal for goal projects
- [ ] Weekly Goal: remaining monthly goal split across remaining weeks by days (partial weeks get a smaller share), recalculated after each week ends
- [ ] Goal progress on the Time page and Home (this week and this month, plus extra money shown separately)

### Phase 3 — Accounts & transactions
- [ ] Account types: checking, savings, work account (where job earnings collect), credit card
- [ ] Credit cards: total credit line, amount used, amount available (automatic), interest rate, due date — entered by you
- [ ] Enter an expense or deposit manually in a few taps (amount, account, category, date, note)
- [ ] Running balances update automatically for each account
- [ ] Transfers between accounts (work account → checking, checking → savings, paying a card)
- [ ] Weekly transfer reminder on your chosen day, showing how much is waiting in the work account
- [ ] Income sources you can add/edit/remove; deposits tagged by source
- [ ] Spending categories you can add/edit/remove, with smart defaults (remembers category for repeat merchants)
- [ ] Transaction list with search and filters
- [ ] Spending charts: by category, by account, month over month
- [ ] Optional: import transactions from a bank CSV file

### Phase 3b — Category budgets
- [ ] Monthly budget amount per category; actual spending fills in automatically; amount left and progress bar
- [ ] Bills, debt payments and subscriptions budget rows calculated automatically from their own sections
- [ ] Budget vs. actual chart by category
- [ ] Warning when a category is close to or over budget

### Phase 4 — Monthly bills, subscriptions & scheduled income
- [ ] Recurring bills list (name, amount, due day, account it's paid from)
- [ ] Subscriptions as their own group, with monthly and yearly cost totals
- [ ] Scheduled income (money that arrives on a set schedule)
- [ ] Monthly overview / beginning-of-month checklist: what's due, when, paid vs. unpaid
- [ ] Calendar view of due dates
- [ ] Mark a bill paid → automatically creates the expense transaction
- [ ] Upcoming/overdue alerts on the dashboard
- [ ] Optional: browser/phone notifications before due dates

### Phase 5 — Debt tracking & payoff
- [ ] Debt home page: totals across all debts (credit cards + loans + other), total credit used vs. available
- [ ] Credit card debt pulled automatically from the credit card accounts
- [ ] Loans with a balance (e.g. car loan) — paying the linked monthly bill lowers the balance
- [ ] Other debts: medical (several providers), collections (with agency name), tax debt (with or without a payment plan), other
- [ ] Each debt: balance, interest rate, minimum payment, due date, status, notes
- [ ] Log payments against a debt → balance updates automatically
- [ ] Payoff optimizer: highest interest rate first (avalanche), with snowball for comparison
- [ ] "Extra money per month" input → recommended payment for each debt
- [ ] Projected payoff date and total interest saved
- [ ] Debt-free timeline chart

### Phase 5b — Savings goals
- [ ] Add / edit / delete savings goals (name, target amount, target date)
- [ ] Progress bars and "save $X a month to reach this on time"
- [ ] Transfers to the savings account count toward goals
- [ ] Alert when a goal is falling behind

### Phase 6 — Dashboard & automation
- [ ] Money left this month at the top of Home (income − bills − budgets − debt payments)
- [ ] Home dashboard: earnings vs. goal, spending, bills due, total debt, savings progress
- [ ] Income from time tracking flows into budget totals
- [ ] Automatic new month: budgets and bills carry over, past months saved and comparable
- [ ] Monthly summary (income vs. expenses vs. debt payments)
- [ ] Notes: attach notes to bills, debts, transactions and time entries, plus a general notes page
- [ ] Quick-add button for expenses from any screen

### Phase 7 — Polish & launch
- [ ] Mobile-friendly layout check on phone
- [ ] Test calculations (earnings, goals, balances, interest, payoff math)
- [ ] Starter setup file with your names (accounts, cards, categories, bills, subscriptions, debts, goals) — no amounts, kept off GitHub, loaded with Restore from backup
- [ ] Enter your real amounts in the app
- [ ] Write a short README (how to use, how to back up)
- [ ] Final deploy and install on your phone

---

## Completed

### Planning
- [x] Create project checklist
- [x] Review the existing budget spreadsheet and decide which features to add (27 questions)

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
