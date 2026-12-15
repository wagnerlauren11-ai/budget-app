# Budget

A personal budget app that runs in the browser and installs on your phone like a regular app.

**Open it:** https://wagnerlauren11-ai.github.io/budget-app/

Your data is stored **only on the device you use it on**. Nothing is sent to a server, and none of your numbers are saved in this GitHub repository.

## Install on iPhone

1. Open the link above in **Chrome** (or Safari).
2. Tap **Share**, then **Add to Home Screen**.
3. Open the app from its Home Screen icon from now on.

To check which version you have, scroll to the bottom of **Home** or **Settings**.

## What each tab does

| Tab | What it's for |
|---|---|
| **Home** | Money left this month, your weekly goal, bills coming up, anything overdue or over budget |
| **Time** | Stopwatch, manual time entries, pay rate per project, monthly/weekly goal, hours and earnings by week, month, year or a custom range (e.g. a pay period) |
| **Money** | Expenses, income and transfers across all accounts and cards; budgets by category; savings goals; import from a bank file |
| **Bills** | Bills, subscriptions and scheduled income, as a list or calendar; mark them paid or let autopay record them |
| **Debt** | Credit cards (limit, used, available, rate) and other debts (loans, medical, collections, taxes), with a payoff plan ordered by highest interest rate |
| **More** | Notes, Settings, backups |

## Everyday use

- **Add an expense:** tap the green **+** button. The app remembers the category and account you last used for the same store.
- **Pay a bill:** Bills › tap the bill, check the amount and tap **Save**. Bills set to autopay are recorded for you on their due date.
- **Track work time:** Time › pick a project › **Start**. Earnings go to the account the project pays into.
- **Import from your bank:** Money › Activity › **Import bank file**. Download a PDF statement or a CSV from your bank or card website first. PDFs are read on your phone with pdf.js (in `js/vendor`); if one reads oddly, use the CSV instead. Entries already in the app and card payments are left unticked so nothing is counted twice. You can also choose a photo or screenshot of a statement; it's read on your phone with Tesseract (in `js/vendor/ocr`). Imported entries wait in Money › **Review** and only count once you tap **Upload all** at the end. **Bank files** (next to Import) lists every imported file with View, Rescan and Delete; the files stay on your phone and aren't in backups. In Review, picking **Bills**, **Subscriptions** or **Debt payments** asks which one it paid (and the due date for bills); after Upload all the bill shows as paid and the debt or card goes down.
- **Bill reminders:** Settings › **Bill reminders**. Reminders appear when you open the app, and the app icon shows a badge with the number of bills due. (Phones can't wake a web app on a schedule without a server.)

## Back up your data

Because your data lives only on your phone, **download a backup regularly**: Settings › **Download backup**, then save the file to iCloud Drive or Google Drive. Home reminds you when it's been a while.

- **Restore or move to a new device:** Settings › **Restore from backup** and choose the file. This replaces what's on the device.
- Clearing your browser data or deleting the app can erase your data, so back up first.

## Publishing updates (for the owner)

Changes are made in this folder on the Mac, then published with **GitHub Desktop › Push origin**. The site updates within a minute or two; close and reopen the app on your phone to get the new version.

To preview on the Mac, run this in the project folder and open http://localhost:8765:

```bash
python3 -m http.server 8765
```

## How it's built

Plain HTML, CSS and JavaScript with no build step, hosted on GitHub Pages. Data is kept in the browser's local storage; a service worker makes it work offline.
