# Budget App — Project Checklist

Status key: `[ ]` to do · `[~]` in progress · `[x]` done (finished items move to **Completed** at the bottom)

**Approach:** a plain HTML/CSS/JavaScript web app (no build tools needed) that installs on your phone like an app, hosted free on GitHub Pages from your own repo. Your financial data stays on your device (browser storage), never in the GitHub repo, with download/restore backups.

**Live site:** https://wagnerlauren11-ai.github.io/budget-app/ · **To publish updates:** say "send update" and Claude publishes it; then in GitHub Desktop click **Fetch origin** and **Pull origin**

**Preview on this Mac:** run `python3 -m http.server 8765` in this folder, then open http://localhost:8765

---

## To Do

### Next update (sent together when you say "send update")
Numbered in the order we discussed them. ✅ = built and waiting to be sent.

Nothing waiting.

> Decisions from the spreadsheet review are saved in `REVIEW.md` (private, never uploaded). No dollar amounts are preloaded; you enter them in the app.

### Fix later
- [ ] Earnings picture upload still doesn't work with your real pictures (you're adding entries manually for now)

### Your setup (on your phone)
- [ ] Close and reopen the app on your phone and check the bottom of Home says version 3.48
- [ ] Bank files: tap **Attach file** on "Earlier import" (Money › Activity › Bank files) and choose the statement PDF, so it can be rescanned
- [ ] Send `my-data-setup.json` to your phone (AirDrop → Save to Files) and load it: Settings → Import setup file
- [ ] Enter your real amounts: account balances, credit lines, interest rates, bills, debts, pay rates, monthly goal, budgets
- [ ] **Reminder:** look up the Indigo card's interest rate (APR) and add it (Debt › Indigo). Home shows a reminder until it's filled in
- [ ] Grocery Money: set its day and amount when known, then tick Active (Bills › Manage)

---

## Completed

### Updates
- [x] Publish version 3.48: Earnings Tiers 2 and 3 need the debt actually paid, with a note showing how much
- [x] Publish version 3.47: Earnings manual entry button, goal amounts swapped, hours and earnings by week, month and year
- [x] Publish version 3.46: earnings pictures read the time and pay rate, including small, faint and dark-mode text
- [x] Publish version 3.45: interest rates show rounded to 2 decimals; the math still uses the full number
- [x] Publish version 3.44 (pull request merged)
- [x] Credit cards have a **Monthly fee** line; it shows on the card and the payoff calculator counts it
- [x] Credit cards have a **Monthly periodic rate (%)** line; the payoff calculator uses it for each month's interest
- [x] Version 3.44
- [x] Publish version 3.43 (pull request merged)
- [x] Earnings: three monthly goal tiers (budget; budget + debt pay-down; that + $1,000), and the Weekly Goal aims at the next tier not reached
- [x] Version 3.43
- [x] Publish version 3.42 (pull request merged)
- [x] Money: the **All types** filter is inside Transactions; **Bank files** and **Import bank file** sit beside the heading when it's open, with no blank space when it's closed
- [x] The **Earnings** tab icon is a dollar sign instead of a stopwatch
- [x] Version 3.42
- [x] Publish version 3.41 (pull request merged)
- [x] Money › Activity: the account filter and search bar are inside the **Transactions** drop-down
- [x] Money is one page: the tabs across the top are gone (Review opens from its banner), and everything on the Budget and Savings tabs is removed
- [x] Money: tap a category in Spending by category to set its budget, rename it, or add one
- [x] Money: one **Accounts** box, and a **Credit cards** box with total used / credit line at the top right
- [x] The work account is deleted
- [x] Time becomes **Earnings**: stopwatch removed, upload a picture of your pay (read on your device, you check it), average hourly pay and weekly hours, high score with Weekly / Monthly buttons, monthly and Weekly Goal kept
- [x] Version 3.41
- [x] Publish version 3.40 (pull request merged)
- [x] Money › Activity: **Spending by category** now comes before **Transactions**, and Transactions is a drop-down that stays closed until you open it
- [x] Spending by category shows **spent / budget** as a total and on each category
- [x] Version 3.40
- [x] Publish version 3.39 (pull request merged)
- [x] Check and upload: **Edit** opens that transaction on the one-at-a-time page; Looks right brings you back
- [x] Check and upload: search bar and sorting by **Date**, **A–Z**, **Category** or **Deposit / Withdrawal**
- [x] Version 3.39
- [x] Publish version 3.38 (pull request merged)
- [x] Zelle deposits that mention food, groceries or a grocery store (Publix, Food Lion and so on) are suggested as **Grocery Money**
- [x] Zelle deposits that mention "kids" are suggested as **Babysitting**
- [x] Version 3.38
- [x] Publish version 3.37 (pull request merged)
- [x] Fixed: rent payments from earlier months (like last month's statement) are now counted in the rent total and **Already counted** list
- [x] Version 3.37
- [x] Publish version 3.36 (pull request merged)
- [x] Review: under the rent total, a list of the payments already counted for that month, including reviewed ones not uploaded yet
- [x] Version 3.36
- [x] Publish version 3.35 (pull request merged)
- [x] Review › Edit: the **date** can be changed
- [x] Review: a **month** dropdown sits next to Rent, set to the month the payment fills; choose another and the running total follows
- [x] Version 3.35
- [x] Publish version 3.34 (pull request merged)
- [x] Review one at a time: a **Reviewed** button at the top lists what you've checked, with search, sorting (date, A–Z, category, deposit/withdrawal) and **Back to where I left off**
- [x] Version 3.34
- [x] Publish version 3.33 (pull request merged)
- [x] The **version and update time** line shows at the bottom of every page, as it did on Home
- [x] Review's **Edit** screen has a **Delete** button to remove a transaction before it's uploaded
- [x] Version 3.33
- [x] Publish version 3.32 (pull request merged)
- [x] **Review last action** button at the bottom of every screen: shows your last saved change, lets you edit what it touched, and has **Undo entire action** (one step back)
- [x] Fixed: on Review, ticking a **due date** under Rent (or another bill) no longer closes the list
- [x] Review never asks to **always file** anything with "amazon" in its name (no pop-up, and no tick box in Edit)
- [x] Review: the **back arrow** shows what you last reviewed, newest first; **Skip** sends a charge to the back of the line
- [x] Review one at a time: charges left over from store groups come first, then everything in suggested-category order
- [x] Deposits get a **Pre-selected** income source, based on what you chose before for the same name
- [x] **Refunds / payback** (and Payback withdrawals) list transactions of the **same amount** first, marked "Same amount"
- [x] Review never asks to **always file** rent (by name, or a payment linked to your Rent bill)
- [x] Review one at a time: no pop-up after **Looks right**; an **Always file…** tick box sits under the button instead
- [x] **Rent** is one total a month, due by month end, paid in pieces: picking Rent shows what's left, this payment and what's left after; payments fill the oldest unpaid month first
- [x] Version 3.32
- [x] Publish version 3.31 (pull request merged)
- [x] Backup password boxes no longer let the phone auto-capitalize or auto-correct what you type while **Show password** is ticked
- [x] **Split a deposit** between income sources (Review's **Split** button, Check and upload, and Money › Activity). Each part has a source, amount and optional note; a Refunds / payback part picks the purchase it refunds, and a Borrowed funds part can be paid back
- [x] Version 3.31
- [x] Publish version 3.30 (pull request merged)
- [x] Backup password boxes (making a backup and restoring one) have a **Show password** tick box
- [x] Version 3.30
- [x] Publish version 3.29 (pull request merged)
- [x] Review › Edit: the name field is now "Name shown in your app" (the bank's text is kept and shown). New checkbox "Always file future … under this category and show them with this name" saves a rule keyed on the bank text that also carries your name, so future imports get the category and the new name. Looks right also offers the rule when you only renamed (not just when you changed the category).
- [x] Backups are password protected: **Download backup** asks for a password (twice, never stored) and makes a locked `.locked.json` file you can save to iCloud Drive; **Restore from backup** asks for the password (older unlocked backups still open). Use it to see your data on the computer.
- [x] Version 3.29
- [x] Publish version 3.28 (pull request merged)
- [x] Updates reach your phone right away: the app now checks GitHub for the newest files every time it opens, instead of using a copy the browser kept for up to 10 minutes
- [x] Version 3.28
- [x] Publish version 3.27 (pull request merged)
- [x] Review (bank file uploads): the "Due date this pays" dropdown for a bill is now tick boxes ("Due dates this pays"), on the one-at-a-time card and in Check and upload; tick two weeks of rent and one $410 payment counts as $205 toward each. Also fixes the Bills payment form so it matches
- [x] Version 3.27
- [x] Publish version 3.26 (pull request merged)
- [x] Grocery Money (income source with "grocer" in its name): not counted as income and taken out of what you spent on groceries in the same week or month, with no link to a purchase; Spent, budgets and Money left use the net. Home has a new **Groceries this month** tile; tap it for total spent, Grocery Money given to you and the net, with a This month / This week switch
- [x] Total income only counts deposits marked Remote job, Babysitting or Other earned income (plain "Other", Grocery Money, Refunds / payback, Borrowed funds and unmarked deposits are left out)
- [x] Bills: when paying a bill (e.g. Rent), tick more than one due date; one payment of $410 counts as $205 toward each of two $205 weeks, and both show Paid. Reopening the payment shows both ticked
- [x] Version 3.26
- [x] Publish version 3.25 (pull request merged)
- [x] Review: after Skip or Looks right, the next transaction's card is scrolled to the top of the screen (the page header sits just above; scroll up to see it)
- [x] Bank files: a line like "Checking: 12/1/26 last transaction added" and a **Last transaction history** button that lists every account with its last imported file and that file's last transaction date
- [x] Every date uses month/day/2-digit year with digits only (12/1/26): Home header, transaction day headings, Review, bills and due dates, Bank files, time weeks, backup and version times, refunds. Month-only labels (December 2026, chart months) and weekday names are unchanged
- [x] Payback (paying someone back): new withdrawal category "Payback" (added automatically); picking it shows a search (name or date) for the "Borrowed funds" deposit you're paying back. Borrowed funds are never counted as income; the payback counts as spending; the deposit shows "Paid back $40 · still owe $60"
- [x] Version 3.25
- [x] Publish version 3.24 (pull request merged)
- [x] Income source "Refunds / payback" (any source named refund or payback): not counted as income; Add/Edit transaction and Review show a search (by name or date) to pick the withdrawal it refunds; the withdrawal shows "Refunded $20 · net $30" and budgets, Spent and category totals use the net
- [x] Version 3.24
- [x] Publish version 3.23 (pull request merged)
- [x] Review (one at a time): ← → arrows at the bottom of the card to go back and forth between transactions, including ones already checked (marked "Already checked"), with "3 of 12" between them
- [x] Closing and reopening the app keeps your place in Review (stores or one at a time, skipped charges) and the category you picked but hadn't confirmed yet
- [x] Version 3.23
- [x] Publish version 3.22 (pull request merged)
- [x] Zelle payments are never put in a "Review by store" group; they are always reviewed one at a time (matches "zelle" in the bank description, the name, or a cross-referenced Zelle description)
- [x] Rescan keeps names you changed (Rename or Edit), in both "Keep past choices" and "Start fresh", and Review shows the changed name
- [x] Notes box (several lines) when you add or edit a transaction, and in Review's Edit; Money › Activity shows the first part of the note with **Show more / Show less**; notes stay after a rescan
- [x] Version 3.22
- [x] Publish version 3.21 (Claude merged the pull request)
- [x] "+ Add new income source…" in Review (one at a time and Check and upload) and in Add transaction
- [x] Cross-referencing fixed: Zelle-style screenshots are read loosely (name, amount, date and memo on separate lines; "Today"/"Yesterday"; dates without a year), a single file can be "Descriptions only" for transactions already in the app, and the file card lists what was read and what matched
- [x] Publish version 3.20 (Claude merged the pull request)
- [x] Review by store only groups charges with exactly the same description
- [x] Publish version 3.19 (Claude merged the pull requests)
- [x] Review by store: swipe a charge right (under "See N charges") to take it out of the group and send it to one-at-a-time review; the app asks whether to remember that description stays out of that store's group next time
- [x] Publish version 3.18 (Claude merged the pull request); checked on the phone
- [x] Review (by store and one at a time) shows each transaction's description exactly as the bank file has it (e.g. "PAYMENT TO AVANT INC"), with no "On the bank file:" label. PDFs: wrapped descriptions are joined and a Category column is left out; CSV: the description column is picked over a category column; photos read the same way as PDFs
- [x] Rescan › "Start fresh" suggests the category you picked before for each transaction (in the Pre-selected bubble), for you to confirm
- [x] Import several files at once (mix PDF, CSV and photos), each with its own account. With 2 or more, the app asks whether to cross-reference them: tag each file Transactions or Descriptions only (e.g. a Zelle screenshot). Lines match by amount, up to 3 days apart, transfer lines first; the Zelle description shows under the bank text, sets the name and category guess, and unmatched lines are listed but not added
- [x] Publish version 3.17 (Claude merged the pull request)
- [x] "+ Add a new bill / subscription / debt…" in every Which bill? dropdown (Review by store and Check and upload), even when none are set up yet
- [x] Version 3.17
- [x] Publish version 3.16 (pull request merged on GitHub)
- [x] Money tabs bar at the top (Activity, Accounts, Budget…) only slides left and right, not up and down
- [x] Imports guess the bill, subscription or debt too (from past payments to the same store, the name, a shared word, or the amount); the bubble shows "Subscriptions: Netflix". If it isn't set up yet, Review offers "+ Add Netflix as a subscription"
- [x] Add a new category, bill, subscription or debt right from Add transaction and the Review card; Add transaction also asks which bill or subscription it paid
- [x] Review by store: "+ Add new category…" in each store's category dropdown
- [x] Every list of names is A to Z (categories, bills, subscriptions, debts, accounts, income sources, goals, projects, plans, rules); "Other" stays last, credit cards stay sorted by amount used, and date or amount lists keep their order
- [x] Version 3.16
- [x] Publish versions 3.14 and 3.15 (pull request merged; showing on the phone)
- [x] Review card: categories as a list; Bills, Subscriptions and Debt payments open (arrow) to show your bills, subscriptions or debts
- [x] Review card: the pre-selected choice shown as a bubble above the list
- [x] Review and Check and upload show the full description from the bank file
- [x] Version 3.15
- [x] Review: after picking Bills, Subscriptions or Debt payments, choose which one (and which due date); it counts as paid once uploaded, so no "Has this been paid?" question
- [x] A bill only counts as paid once payments for that due date add up to its amount ("$X paid so far" on Bills)
- [x] Paying a credit card from the Debt list is recorded as a card payment, so the card balance and payoff ring go down
- [x] Imports pre-select a matching bill, subscription or debt with "Check this"
- [x] Version times use Eastern time (South Carolina)
- [x] Version 3.14
- [x] Publish version 3.13 (pull request merged; showing on the phone)
- [x] Bank files (Money › Activity): see every imported statement, View, Rescan (keep past choices or start fresh) or Delete
- [x] Imported transactions wait in Review and don't count until **Upload all**
- [x] End of Review: "Check and upload" overview by date, with category, Edit and Upload all
- [x] Import a photo or screenshot of a statement (read on the phone)
- [x] Version 3.13
- [x] Publish version 3.12 (pull request merged on GitHub)
- [x] Bank imports follow the sign on each amount: "-" is money out (withdrawal), "+" is money in (deposit)
- [x] Review: fix an already-imported statement's withdrawals/deposits by choosing the file again
- [x] Review: **Edit** button to change a transaction's name, amount, and withdrawal/deposit
- [x] Version 3.12
- [x] Import bank statements as PDFs (Money › Import bank file); CSV files still work
- [x] Version 3.11
- [x] "Repeating charges" on Home: add a charge that repeats as a subscription or bill, or update a bill with the same name that has empty boxes
- [x] Version 3.10
- [x] Rename a store once and every transaction with that name changes too; bank imports use the new name (Settings › Store names)
- [x] Version 3.9
- [x] Flag possible duplicate charges (same date, store and amount) with Edit, Delete or Keep all
- [x] "Has this payment been completed?" is now a section on Home under Needs attention (no pop-up)
- [x] Store names drop ".com" (Amazon.com → Amazon), including ones already saved
- [x] Version 3.8
- [x] Bank import review: grouped by store, then one at a time (Money › Review), with a count on the Money tab
- [x] Category rules ("Always file Shell under Gas?"), editable in Settings
- [x] Smarter first guesses from store keywords, with "Check this" on unsure ones
- [x] Split one charge across categories (budgets and totals count each part)
- [x] Version 3.7
- [x] Version line shows the time of the update as well as the date (version 3.6)
- [x] Needs attention links open the exact form with the empty box highlighted
- [x] After saving, a pop-up offers to add a reminder for empty boxes or leave them blank
- [x] "Has this payment been completed?" (Yes records it, No keeps it in Needs attention, Update details opens the bill)
- [x] Version 3.5
- [x] Payoff plans: choose which debts to include, plan by monthly amount or payoff date, Save plan with a name
- [x] "Your payoff plans" list above the calculator (open, update, rename, stop)
- [x] Budget screen ring showing what's left to pay this month on each plan, with "Goal Reached!"
- [x] Version 3.4
- [x] Two savings accounts: Emergency Fund (Reserve) and Long Term (Growth) (renamed automatically on your phone)
- [x] Removed the last-4-digits field
- [x] Credit cards sorted by amount used, highest first
- [x] Screen no longer zooms; number boxes showing 0 clear when tapped
- [x] 20 color schemes (Settings › Color scheme)
- [x] Home reminds you about cards with no interest rate
- [x] Version 3.3
- [x] Import transactions from a bank CSV file (Money › Activity › Import bank file; skips duplicates and card payments)
- [x] Bill reminders: notifications when the app opens plus an app-icon badge (Settings › Bill reminders)
- [x] Custom date ranges in time reports (e.g. pay periods), with back/forward by the same length
- [x] Write a short README (how to use, how to back up)
- [x] Version 3.2
- [x] Publish the update: GitHub Desktop → **Push origin**
- [x] Show the app version at the bottom of Home and Settings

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

### Phase 2b — Earnings goal
- [x] Saturday added as a week-start option (weeks run Saturday–Friday)
- [x] Projects marked "counts toward goal" or "extra money"; earnings can flow into a chosen account
- [x] Monthly earnings goal (carries over to the next month until changed)
- [x] Weekly Goal split by days, recalculated after each week from what you actually earned
- [x] Goal progress on the Time page and Home, with extra money shown separately

### Phase 3 — Accounts & transactions
- [x] Account types: checking, savings, work account, credit card
- [x] Credit cards: total credit line, amount used, amount available (automatic), interest rate, minimum payment, due date
- [x] Add expenses, income and transfers in a few taps; + button on every screen
- [x] Running balances update automatically (job earnings flow into the work account)
- [x] Transfers between accounts, including paying cards and moving money to savings
- [x] Weekly transfer reminder on your chosen day, showing how much is waiting in the work account
- [x] Income sources you can add/edit/remove
- [x] Spending categories you can add/rename/archive; remembers category and account for repeat descriptions
- [x] Transaction list with month, account and type filters plus search
- [x] Spending charts: by category and last 6 months

### Phase 3b — Category budgets
- [x] Monthly budget per category with spent, left and progress bars; budgets carry forward month to month
- [x] Bills, subscriptions and debt payment rows calculated automatically; savings row counts transfers to savings
- [x] Budget vs. spent shown for every category
- [x] "Almost used" and "Over budget" warnings (also on Home)

### Phase 4 — Bills, subscriptions & scheduled income
- [x] Bills, subscriptions and scheduled income: monthly, weekly, every 2 weeks or yearly
- [x] Subscription monthly and yearly cost totals
- [x] Month list with paid/unpaid, due soon and overdue status
- [x] Calendar view of due dates
- [x] Marking a bill paid creates the expense; a bill can pay down a linked debt (car payment → car loan)
- [x] Autopay: bills and income marked automatically on their dates
- [x] Overdue and coming-up bills on Home

### Phase 5 — Debt
- [x] Debt home page with total debt, credit used vs. available and utilization
- [x] Credit card debt pulled from the credit card accounts
- [x] Loans, medical, collections (with agency), taxes (payment plan or not), personal and other debts
- [x] Log payments against a debt → balance updates
- [x] Payoff plan: highest interest first or smallest balance first, with a monthly amount you choose
- [x] What to pay on each debt this month, payoff dates, debt-free date, interest saved
- [x] Total-owed-over-time chart

### Phase 5b — Savings goals
- [x] Add / edit / delete savings goals with target amount and date
- [x] Progress bars and "save $X a month to finish on time"
- [x] Transfers to the savings account count toward a chosen goal
- [x] "Behind schedule" warning

### Phase 6 — Dashboard & automation
- [x] Money left this month on Home, plus what's left if you reach your goal
- [x] Home shows weekly goal, needs-attention alerts, hours, spending, bills due, total debt, savings and upcoming bills
- [x] Job earnings count as income in budgets and money left
- [x] Automatic new month: budgets, bills and goals carry over; every page can look back at past months
- [x] Monthly summary with comparison to last month (Money › Budget)
- [x] Notes page, plus notes on bills, debts, accounts, transactions and time entries gathered in one place

### Phase 7 — Polish
- [x] Phone layout checked on every page
- [x] Calculations tested (earnings, goals, balances, budgets, payoff math)
- [x] Private starter setup file with your names (no amounts, kept off GitHub) and Settings → Import setup file
- [x] Older saved data upgrades automatically without losing anything
