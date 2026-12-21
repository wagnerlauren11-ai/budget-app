# Budget App — working notes for Claude

## How to ask the user questions
- Ask **one question at a time**, always as **multiple choice** (use the AskUserQuestion tool), with a recommended option first when there is one.
- Before building a new feature, ask about anything unclear in the request and offer suggestions (one question at a time, as above), then build it.
- Keep a record of where a question session left off in `REVIEW.md` (gitignored, never committed). If the conversation detours to another topic, return to the next unanswered question in `REVIEW.md` afterward.

## Project rules
- Lists of names (categories, bills, subscriptions, debts, accounts, etc.) are sorted A to Z unless the user has asked for another order (e.g. credit cards by amount used). Lists by date or amount keep that order.
- Every date shows as month/day/2-digit year, digits only (12/1/26). Month-only labels and weekday names are fine as they are.
- When the user doesn't say which part of the app they mean, assume the **Review** section, until they say they're switching or name another section.
- Plain HTML/CSS/JS, no build step. Hosted on GitHub Pages (public repo): never commit personal financial data.
- Keep `CHECKLIST.md` current: check off finished tasks and move them to **Completed**.
- **Updates are batched.** Build each requested change right away, but list it under **Next update** at the top of `CHECKLIST.md` instead of publishing it, numbered in the order the requests were discussed (1, 2, 3…), with ✅ once built. When the user says **"send update"**, publish everything on that list as one update: bump the version once, push, open one pull request and **merge it yourself** (the user approved this), then move the items to **Completed**.
- **Always publish updates myself.** On "send update" do the whole thing (branch, push, pull request, merge) with the GitHub tool in `.tools/gh` (set `GH_CONFIG_DIR` to `.tools/gh-config`; push with `git -c credential.helper= -c "credential.helper=!f() { \"<path to .tools/gh>\" auth git-credential \"\$@\"; }; f" push`). Only if something goes wrong (sign-in expired, push or merge refused), say plainly that there was an issue and give the manual GitHub Desktop steps.
- After publishing, the user only needs GitHub Desktop: give numbered steps for **Fetch origin** then **Pull origin** on **main** so the Mac copy matches, and remind them to reopen the app to see the new version.
- Whenever the user has to do something on GitHub (website or GitHub Desktop), give numbered step-by-step instructions: what to open, which button to click, and what they should see.
- **Keep going through the checklist on your own:** when a task is done (or a conversation ends), move straight to the next unchecked To Do item without waiting to be told. Skip items only the user can do on their phone; remind them of those instead.
- Bump `APP_VERSION`/`APP_UPDATED` (Eastern time for South Carolina, from `TZ=America/New_York date "+%Y-%m-%dT%H:%M"`) in `js/version.js` and `CACHE` in `sw.js` with every published change.
