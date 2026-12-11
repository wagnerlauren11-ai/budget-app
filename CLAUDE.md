# Budget App — working notes for Claude

## How to ask the user questions
- Ask **one question at a time**, always as **multiple choice** (use the AskUserQuestion tool), with a recommended option first when there is one.
- Keep a record of where a question session left off in `REVIEW.md` (gitignored, never committed). If the conversation detours to another topic, return to the next unanswered question in `REVIEW.md` afterward.

## Project rules
- Plain HTML/CSS/JS, no build step. Hosted on GitHub Pages (public repo): never commit personal financial data.
- Keep `CHECKLIST.md` current: check off finished tasks and move them to **Completed**.
- The user publishes by clicking **Push origin** in GitHub Desktop.
