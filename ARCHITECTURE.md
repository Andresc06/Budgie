# How Budgie works (the short version)

## The 30-second pitch
Budgie is a private budgeting app for a household. It replaces a Google Sheet: you import your transactions
(spreadsheet, bank CSV or statement PDF), it sorts and totals them, and it can split costs with other people.
Each person has their own profile and **can only ever see their own data plus what was shared with them**.
It also has an "Ask" feature powered by an AI, but the AI **never sees your transactions, only totals**, and you can
preview the exact message before anything is sent.

## The one-minute tour (what to say when someone asks "how is it built?")
- **Next.js (React) app, TypeScript everywhere.** Pages render on the server and talk to the database directly.
- **One small database layer.** SQLite on my laptop, Turso (hosted SQLite) in production. Same code for both, because
  the app only talks to a tiny interface (`prepare / get / all / run / transaction`) in `src/lib/db/client.ts`.
- **One file per area of data** in `src/lib/db/repo/` (transactions, splits, bills, goals...). Every function takes the
  logged-in profile's id and puts it in the SQL, so there is no way to forget the privacy filter.
- **Pure logic is separate from the database**, so it is easy to test: money math, split math, forecasts, CSV parsing.
  About 420 automated tests run in a few seconds.

## Decisions, and why (these are good interview answers)
| Decision | Why |
|---|---|
| **Money is stored as whole cents (integers)** | Floating-point can't represent 0.1 exactly: `1.005 * 100` is `100.49999`. Cents never drift. One shared `toCents()` is used everywhere. |
| **Every imported row gets a "fingerprint"** | Importing the same file twice must add nothing. The fingerprint (date, amount, description, account, plus a counter for true duplicates) makes imports safe to repeat. |
| **Privacy is enforced in the data layer, not the UI** | Hiding a button isn't security. Every query is scoped by `profile_id`, and tests try to read another profile's rows by guessing ids. |
| **The AI only gets aggregates** | Totals per category are enough to answer "where did my money go?". Transactions, merchant names and account names never leave the computer unless the user turns merchants on. A "Preview what would be sent" button shows the exact text. |
| **AI output is never trusted** | A name or category suggested by the AI is cleaned and checked against the user's own category list before it is used. Bank text is treated as data, not instructions (prompt-injection defence). |
| **Heads-up alerts are plain math, not AI** | "Eating Out is on pace to pass its plan" is a simple projection from the user's own history. It is explainable, free, instant and private. See `src/lib/forecast.ts`. |
| **Passwords: scrypt + a login limit stored in the database** | Slow salted hashing, and 5 tries per 15 minutes per profile. The counter lives in the database so it still works when a host runs several copies of the app. |
| **A public demo mode** | `BUDGIE_DEMO=1` swaps in a throwaway in-memory database filled with made-up data and switches off uploads, paid AI and account changes, so the app can be shown publicly without any real data or API keys. |

## Where things are
```
src/app/           pages and server actions (the "(app)" folder needs a login)
src/proxy.ts       runs before every request: host check + security headers
src/lib/db/        database layer; repo/ has one file per kind of data
src/lib/import/    bank CSV and statement-PDF import
src/lib/xlsx/      Google-Sheet (.xlsx) import
src/lib/ai/        what the AI is allowed to see, and the prompts
src/lib/forecast.ts   heads-up math (pure, tested)
src/lib/demo*.ts      demo mode
tests/             Vitest
```

## "What would you do next?" (honest answers)
- Passkeys / two-factor login, and a per-IP login limit.
- Installable phone app (PWA).
- End-to-end browser tests in CI.
