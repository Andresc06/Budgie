# Budgie

A private budget app for a household: import your bank data, see where the money goes, split costs with other
people, and ask questions in plain English. Built with Next.js, TypeScript and SQLite/Turso.

**Live demo: [budgie-demo.vercel.app](https://budgie-demo.vercel.app)** — press “Try the demo”. It runs on made-up data; nothing you do is kept.

![A short tour of the demo](docs/img/demo.gif)

**What it does**
- Each person has a profile and sees only their own data and what others shared with them.
- Imports a Google Sheet (.xlsx), bank CSV files and statement PDFs. Importing the same file twice adds nothing.
- Splits purchases between profiles and keeps a running balance, with payments and disputes.
- Tracks savings goals, net worth, bills and subscriptions.
- Shows "heads-up" messages such as "Eating Out is on pace to finish $96 over plan", calculated on your own computer.
- Answers questions in plain English using only totals (never transactions). A button shows the exact message first.
- Works on laptops, iPads and phones.

| Laptop | iPad | Phone |
|---|---|---|
| ![Overview](docs/img/overview.png) | ![iPad](docs/img/ipad-overview.png) | ![Phone](docs/img/phone-overview.png) |

| Ask: preview what the AI would see | Shared balances and splits |
|---|---|
| ![Ask](docs/img/ask.png) | ![Shared](docs/img/shared.png) |

## Quality checks
Measured on a production build of the demo, on a laptop and on a phone-size screen, in light and dark:

| Check | Result |
|---|---|
| Accessibility (axe-core: WCAG 2.1 A and AA rules plus best practices) | 0 problems on 68 page checks (17 pages × light/dark × laptop/phone) |
| Lighthouse: performance, accessibility, best practices | 100 / 100 / 100 on Login, Overview, Transactions and Bills, desktop and mobile |
| Automated tests | about 430, including [`tests/ai-privacy.test.ts`](tests/ai-privacy.test.ts) |

Lighthouse's SEO score is left out on purpose: the app asks search engines not to index it. Local timings have no network delay, so expect slightly slower numbers once deployed.

Run it yourself: `npm run build && npm run audit` (add `-- --lighthouse` for Lighthouse).

**The privacy promise is tested.** `tests/ai-privacy.test.ts` fills a database with data, collects every merchant, account name, bank, card digit and profile name, and fails if any of them appears in the text sent to the AI. It has been checked by deliberately breaking the code to confirm it fails when it should.

Read next: **[ARCHITECTURE.md](ARCHITECTURE.md)** (how it works and why, in plain words) and **[SECURITY.md](SECURITY.md)**.

## Try the demo (no account, no real data)
Demo mode runs on a throwaway in-memory database full of made-up numbers. It ignores any real database or API keys,
and turns off uploads, paid AI calls and account changes.

**On your own computer**
```bash
npm install
BUDGIE_DEMO=1 npm run build
BUDGIE_DEMO=1 npm start        # open http://127.0.0.1:3000 and press "Try the demo"
```

**Online (Vercel, free plan)** — make a *separate* project from your real one:
1. Push this repository to GitHub.
2. On vercel.com choose **Add New › Project** and import the repository.
3. Under **Environment Variables** add exactly one: `BUDGIE_DEMO` = `1`. Add nothing else (no database, no API keys).
4. Press **Deploy**. Put the link it gives you at the top of this README.
5. If you also host your real app, keep it in a different Vercel project with its own variables.

The data resets whenever the server restarts, and nothing a visitor does is kept.

**Retaking the screenshots and the GIF** (after changing the design):
```bash
npm run build
npm run screenshots            # writes docs/img/*.png from the demo
npm run record                 # writes docs/img/demo.gif
git add docs/img && git commit -m "Update screenshots"
```

---

## Run it (your own copy)

```bash
npm install        # first time only
npm run build      # first time, and after any update
npm start          # then open http://127.0.0.1:3000
```

On the very first visit it asks you to create your profile, then offers to import your Budget spreadsheet
(Google Sheets: **File › Download › Microsoft Excel (.xlsx)**), start with common categories, or start empty.

`npm run dev` runs the same thing in development mode.

The server only listens on `127.0.0.1`, so nothing else on your network can reach it yet.
(Opening it to another person's phone is covered below and needs passwords, which already exist, plus an encrypted connection.)

## Where your data is

`data/budget.db` (SQLite). **Settings › Data & keys › Back up now** saves a copy in `data/backups/`.
To use a different location: `BUDGET_DB=/path/to/budget.db npm start`.

## Everyday commands

| Command | What it does |
|---|---|
| `npm run import:xlsx -- "/path/Budget 2026.xlsx" "Alex"` | Import a spreadsheet into a profile without opening the site |
| `npm run reset-password -- "Alex"` | Set a new password (only possible on this computer) |
| `npm test` | Unit tests |
| `BUDGET_XLSX="/path/Budget 2026.xlsx" npx vitest run tests/real-file.test.ts` | Check the importer against your real file, month by month |
| `npm run typecheck` | Type-check |
| `npm run cert` / `npm run serve:lan` | Certificate and HTTPS server for other devices (see above) |

## Sharing with someone (splits)

- On any transaction: **Split with someone** › Equal, Amount, Percent or All for them. Your budget then counts only your part
  (an $80 charge with $25 hers counts $55 for you), and they get their own entry right away, marked new.
- **Shared** page: one balance ("Sam owes you $25.00"), what each of you paid for the other, and **Record payment**
  (partial payments are fine). They can **Dispute** an item (it stays out of the balance until you mark it resolved).
- **Settings › Rules** can split automatically: "if the statement says NETFLIX, split equally with Sam". You can change the
  split on each row when you review an import.
- Each person only sees what is shared, never the other's other transactions. A shared entry can't be edited (amount, date,
  description) or deleted by the person it was shared with; they dispute it instead.

## Savings, net worth, bills and subscriptions

- **Savings & Net worth:** goals follow your **Savings** transactions (a goal is a Savings subcategory with a target: deposits with the
  same name count toward it). Shows how much you've saved, your real monthly pace and when you'll finish, your savings rate by month
  against a target you choose, and net worth over time.
- **Net worth** = the latest balance of each account you own, minus what you owe on credit cards. Record balances with **Update balances**;
  cards fill in by themselves when you add a statement. Goals are not added on top (that would count savings twice), and money
  someone owes you from splits isn't counted until it's paid. Debts from the spreadsheet aren't included yet.
- **Bills & Subscriptions:** each bill is paid when a **Bills** transaction with the same name falls in that month. You see a calendar,
  "not seen yet" bills, price rises, card due dates and credit use from your latest statements, and subscriptions found
  automatically in your history (monthly charges that repeat 3+ times, or yearly ones). **Add as bill** or **Hide** each one.
  If your latest transaction is more than 3 weeks old, the page shows one note instead of flagging every bill as missing.

## Ask (Gemini, free tier)

1. Get a free key at aistudio.google.com and put `GEMINI_API_KEY=...` in `.env.local`, then restart. The model is `gemini-flash-latest`;
   set `GEMINI_MODEL=...` if Google renames it.
2. **Ask** answers questions in plain English and writes a saved five-bullet summary of the month (Refresh to rewrite it).
3. Gemini only gets totals worked out on your computer: monthly and per-category totals, planned amounts, goals, net worth and the
   shared balance as numbers. Never transactions, descriptions, account names or profile names, and nothing from another profile.
   Merchant names are sent only if you press **Share merchant names** (off by default).
4. On the free tier Google may use what you send to improve its products. There's a limit of 30 requests per person per hour (counted in memory: it restarts with the server, and each server copy counts separately).

Testing without a key: `BUDGET_FAKE_GEMINI_FILE=/path/answer.txt` answers everything with that text (add `BUDGET_FAKE_GEMINI_LOG=/path/log` to record each prompt).

## Open it to another person (their own phone or laptop, home Wi-Fi)

Nothing is opened to the network until you run these. Your Mac has to be on and awake while they use it.

1. `npm run build` (once, and after updates), then `npm run cert`. This makes a private certificate in `data/certs/`.
2. `npm run serve:lan` prints the addresses to open, like `https://192.168.1.20:3443`. Stop it with Ctrl+C.
   Your Mac may ask whether to allow incoming connections: choose Allow.
3. On their device, install the ONE file `data/certs/rootCA.pem` (send it to them by AirDrop or email) so their browser trusts the app:
   - **iPhone/iPad:** open the file, Settings › "Profile Downloaded" › Install, then Settings › General › About › Certificate Trust Settings › turn on "Budget home CA".
   - **Android:** Settings › Security › Encryption & credentials › Install a certificate › CA certificate.
   - **Mac:** double-click it, add it to Keychain Access, open it and set Trust to "Always Trust". **Windows:** double-click › Install › Trusted Root Certification Authorities.
4. They open the address, pick their profile, and log in with their own password.

The certificate is good for 397 days; run `npm run cert` again and restart before it expires (her device keeps trusting the same authority).
Away from home you'd need something like Tailscale; that isn't set up. To keep the Mac awake while it serves: `caffeinate -s npm run serve:lan`.

## Importing statement PDFs (Claude)

1. Put your key in `.env.local` (copy `.env.example`): `ANTHROPIC_API_KEY=sk-ant-...`, then restart the app.
2. **Import** › choose up to 4 PDFs › **Read statements**. This is the step that costs money (about $0.10-0.25 per statement).
3. Review the rows (yellow ones need a look), fix categories, untick rows you don't want, **Add rows to transactions**.

Card payments are skipped, refunds are negative, fees and interest go to Expenses / Others, and your **Settings › Rules**
beat Claude's guess. The same statement imported twice adds nothing. If your Anthropic account runs out of credit the page says so
and tells you where to add more. Each bank needs an account in **Settings › Accounts** with "Import statement PDFs" ticked
(add the last 4 digits if you have two cards from one bank).

Testing without spending anything: `BUDGET_FAKE_CLAUDE_FILE=/path/answer.json npm start` answers every PDF with that JSON.

## How spreadsheet importing works

- Reads categories (`Data` tab), payment methods → accounts, bills, savings goals and debts (`Setup` tab),
  planned amounts, and every transaction on the `JAN`…`DEC` tabs.
- Safe to repeat: every row gets a fingerprint, so importing the same file again adds nothing, and anything you
  changed in the app is kept. Two identical purchases on the same day are both kept.
- Nothing is lost silently. Rows with no date, a date in another month than their tab, a missing subcategory,
  or no category at all are imported and flagged, and listed in the import report.
- Money is stored as whole cents, never decimals.

## Privacy between profiles

Every table is scoped by `profile_id` and every query filters by the logged-in profile (covered by tests).
Another profile cannot read, edit or delete your transactions, even by guessing an ID.
A profile's password can only be reset from this computer, not by another profile.

## Importing a bank CSV
Import › **Bank CSV file**: pick the account the file is from, then the CSV (up to 4 at a time). It is free and instant; no AI is involved.
- Recognized from the header row: a date column + `Description` + either one signed `Amount` column or `Debit` and `Credit` columns (a `Card No.` column is used to warn about the wrong account).
- When a file has both a transaction date and a posting date (`Posted Date`, `Post Date`), the **posting date** is used. A blank posting date (pending row) falls back to the transaction date.
- A bank the app doesn't know: you choose which column is which, once, and the account remembers it.
- "Charges show as" defaults to "Work it out for me" (the sign most rows have is taken as the charges).
- Card payments (AUTOPAY, PAYMENT – THANK YOU…) are listed but unticked, so they don't count as income or spending. Refunds stay negative in their category. Interest and fees go to Expenses › Others.
- Categories come from your Rules, then from merchants you categorized before; anything else says "Pick a category".
- The same charge imported twice (overlapping downloads, or once from CSV and once from a PDF) is only added once.
- Credit-card files are the supported case for now; checking/savings files would need paychecks and transfers handled.
The **Statement PDF** tab (Claude) is unchanged.

## Bills alerts
Every "Worth a look" alert has a **Dismiss** button, and the card has **Dismiss all**. A dismissed alert stays hidden until the same thing changes (for example the bill's price rises again, or a new payment goes missing). "Bring them back" restores everything you dismissed.

## Transaction details
The list uses the whole width. **Double-click** a transaction (or press Enter on it; on touch screens tap "Details ›") to open its details as a card floating in front of the list, next to where you clicked (a bottom sheet on a phone). **Close** (next to Save) , Escape, or a click outside hides it.

## Shared items: paid tick and bulk split
- **Paid tick (Shared page and the Transactions side panel):** on each item *you* paid for, tick "<name> paid me this". The item moves under "Paid", the balance and "still owes you" total go down by exactly that share, and a payment ("Ticked as paid") appears in the history. Untick to undo. Only the person who paid can tick, disputed items can't be ticked, and a ticked split can't be edited until unticked.
- **Split payment (Transactions):** select rows (or "select all shown") → Split payment → Equally / Percent / All theirs → each purchase gets its own split. Already-split rows, income and entries shared with you are skipped and counted in the message.

## Rollover (cash carried over)
Like the sheet's "Rollover" row: Savings & Net worth › Cash carried over. You set an opening balance and its month (the import
fills it from your first month's Rollover cell, and never replaces one you set). Each month then carries in the previous month's
leftover (income − expenses − bills − savings − investments − debts, your share of split purchases only). The Overview shows it
as one line under the month's numbers. It is kept separate from goals and net worth.
Two small differences from the sheet, on purpose: the app counts a row in the month of its date (the sheet uses the tab), and it counts
spending rows that have no subcategory (the sheet's totals skip them).

## What "Saved" counts
By default Saved = Savings and Investments transactions **plus the money you didn't spend that month** (never below zero in an overspent month).
Switch it to recorded savings only with the button under "Saved in <year>" on Savings & Net worth. Goals always follow Savings transactions only,
and the Ask page sends recorded savings only.

## Deleting a profile
Settings › Profiles › Delete (on another profile; you can't delete the one you are logged in as). You must type the profile's name, and its password if it has one.
A backup is saved first in `data/backups/before-delete-*.db`. Everything of that profile is removed, including splits and payments between you two.
What they paid stays in your budget as ordinary entries; what you paid for them counts in full again.

## Layout

```
src/app/            pages (login, setup, overview, transactions, settings, add-profile, api/export)
src/components/     shared UI (menus, forms, dialogs)
src/lib/db/         schema + migrations (migrations.ts) and one repo file per area
src/lib/xlsx/       spreadsheet reader, fingerprints, importer
src/lib/auth/       passwords (scrypt), sessions, login rate limit
tests/              unit tests (the real-file test only runs when BUDGET_XLSX is set)
docs/               screenshots, architecture and security notes
```

Add new database changes as a new entry at the END of `MIGRATIONS` in `src/lib/db/migrations.ts`; never edit an old one.

## Budgie: the database (libsql / Turso)

Budgie is the hosted-ready copy of the budget app. The data layer moved from synchronous better-sqlite3 to **libsql** (SQLite-compatible, async):

- **Local development and tests:** a plain file (`data/budget.db`, or `BUDGET_DB=...`) or `:memory:`. Nothing else is needed.
- **Hosted:** set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` in `.env.local` (or in your host's environment settings). Budgie then uses your Turso database. The schema is created and upgraded automatically on first use.
- **Code shape:** `getDb()` is still synchronous and returns an object with `prepare(...).get/all/run`, `exec`, `batch` and `transaction`, but every call returns a promise, so repo functions are `async`. Inside `db.transaction(async (db) => { ... })` always use the `db` you receive (a statement prepared outside the transaction would not be part of it).
- **Moving your data:** `npm run copy:to-turso -- "/path/to/budget.db"` copies every table into an empty Turso database and checks the row counts.
- **Backups:** a local database can still be copied to `data/backups` (Settings › Data & keys). For a hosted database, keep your own regular copies.
- The scripts `reset-password` and `import:xlsx` also work against Turso when the two variables are set.

### Hosting notes (Turso + Vercel)
- **Speed:** each query to a hosted database is a trip (about 50 ms). Pages fetch independent data together with `Promise.all`, and `getDb()` returns a per-request wrapper that runs an identical read once and forgets it on any write. Set `BUDGIE_SQL_LOG=1` to print every statement with its time when a page feels slow.
- **Keep-alive:** `vercel.json` calls `/api/keepalive` once a day. Set `CRON_SECRET` (any long random text) in Vercel's environment settings; Vercel sends it automatically. The call writes one small row, so the database always sees activity. Without the secret the endpoint refuses (503).
- **Backups:** `npm run backup:turso` saves the whole hosted database (both profiles) into `data/backups` (or any folder you name, for example iCloud Drive). In the app, Settings › Data & keys offers **Download my data** (your own profile only, no password). Deleting a profile first archives a copy inside the database (table `profile_archives`).
- **Imports:** bank CSV files and the Budget Excel (.xlsx) file work on the hosted site. Vercel limits a request to about 4.5 MB, so large statement PDFs don't.
- **Schema version:** kept in the `schema_migrations` table (Turso doesn't allow `PRAGMA user_version`).

### Passwords on the hosted site
- **Required:** with a hosted database every profile must have a password. A profile without one cannot log in (and an old session for it stops working). Creating a profile without a password is refused, and an existing password can be changed but not removed. A local file keeps passwords optional. `BUDGIE_REQUIRE_PASSWORD=1` forces the rule on, `=0` off.
- **Locked out or no password yet?** Whoever runs Budgie sets one from the project folder: `npm run reset-password -- "Name"` (works against Turso when `.env.local` has the two Turso settings).
- **Guessing limit:** 5 tries per profile in 15 minutes, kept in the database (table `login_attempts`) so it holds across all the server copies a host runs. Tries that are turned away don't extend the lock.
- **Cookies** are marked secure automatically when the database is hosted.

### Gemini for bank CSV files
- On Import › Bank CSV file, **Clean up names and suggest categories with Gemini** is ticked by default when `GEMINI_API_KEY` is set. Gemini gets only the merchant text of each purchase or refund (no amounts, dates, card numbers or account names) plus your spending category names, and answers with a clean name and a category from your own list (or none). Card payments are never sent.
- **Order of precedence for a category:** your rules, then what you chose for that merchant before, then Gemini's suggestion (marked “Suggested by Gemini”), otherwise “Pick a category”. Nothing is added until you review it.
- Without a key, or if Gemini is down, the import still works and names are tidied with simple rules (`tidyMerchant`: removes `TST*`, `SQ *`, `AplPay`, `****`, `#store numbers`, and turns SHOUTING into Title Case).
- On Gemini's free plan, Google may use what it receives to improve its products; untick the box to keep merchant text out of it.

## Security notes
- **Passwords:** scrypt-hashed, 8–256 characters. Sessions are random tokens (only their hash is stored), last 30 days, and are all ended when a password changes.
- **Guessing limit:** 5 tries per profile per 15 minutes, applied to the login screen *and* to every other place a password is asked for again (change password, remove password, delete another profile).
- **Browser protections:** every response carries a strict Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`, no-referrer, and HSTS over HTTPS (`src/proxy.ts`).
- **Host check (DNS rebinding):** on a computer-hosted app, requests are only answered for `localhost`, `127.0.0.1`, home-network addresses and `*.local` names. Add others with `BUDGIE_ALLOWED_HOSTS=name1,name2`. A hosted site (Turso) skips this.
- **Open to the Wi-Fi (`npm run serve:lan`)** always requires a password on every profile.
- **Files:** the database file is created readable only by you (`0600`); keep `.env.local` the same (`chmod 600 .env.local`).
- **Uploads** are limited to 15 MB per file. Spreadsheet exports neutralise formulas (`=`, `+`, `-`, `@`).
- **Known trade-offs:** the login screen lists profile names (needed for "Who's using Budgie?"); and because the guessing limit is per profile, someone who knows a profile name can keep it locked for 15 minutes at a time.
