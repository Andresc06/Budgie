# How Budgie works

A plain explanation of how the app is put together and why. It is written so it can be read top to bottom, or used
to look up one topic.

## What the app does
Budgie is a budgeting web app for a household. People bring in their transactions (from a spreadsheet, a bank CSV file
or a statement PDF), the app sorts and totals them by category and month, and it can split a purchase between two
profiles. Each person has their own profile and sees only their own data plus whatever someone shared with them.

## The pieces
- **Next.js with React and TypeScript.** Pages are rendered on the server and read the database directly. Forms call
  "server actions" (functions that run on the server), so there is no separate API to maintain.
- **A database layer that works with SQLite or Turso.** Turso is a hosted SQLite. The app only uses a small interface
  (`prepare`, `get`, `all`, `run`, `transaction`, in `src/lib/db/client.ts`), so the same code runs on a local file, in
  memory (tests and the demo) or on Turso.
- **One file per kind of data** in `src/lib/db/repo/` (transactions, splits, bills, goals and so on). Each function
  takes the logged-in profile's id and uses it in the SQL.
- **Plain logic kept apart from the database**: money math, split math, forecasts and CSV parsing are ordinary
  functions that take values and return values, so they are easy to test. There are about 420 automated tests.

## How one request flows
1. The browser asks for a page. `src/proxy.ts` runs first: it checks the host name and adds security headers.
2. The page calls `requireProfile()`. That looks up the session cookie in the database and either returns the
   logged-in profile or sends the visitor to the login page.
3. The page asks the repo functions for data, always passing that profile's id.
4. The page is rendered and sent back. Forms post to server actions, which check the login again before changing anything.

## Decisions, and the reason for each
| Decision | Reason |
|---|---|
| **Money is stored as whole cents (integers).** | Decimal numbers in code are inexact: `1.005 * 100` gives `100.49999`. Whole cents never drift. One shared `toCents()` function does every conversion. |
| **Every imported row gets a fingerprint.** | Importing the same file twice should add nothing. The fingerprint is built from date, amount, description and account, plus a counter so two identical purchases on one day are both kept. |
| **The privacy rule lives in the data layer.** | Hiding a button is not security. Every query filters by `profile_id`, and tests try to read another profile's rows by guessing ids. |
| **The AI only receives totals.** | Totals per category are enough to answer "where did my money go?". Transactions, merchant names and account names stay on the server unless the user turns merchant sharing on. The Ask page has a button that shows the exact message before anything is sent. |
| **AI output is checked before use.** | A cleaned-up name or suggested category from the AI is length-limited and checked against the user's own category list. Text from a bank file is treated as data, not as instructions. |
| **Heads-up alerts use plain math.** | "Eating Out is on pace to pass its plan" is a projection from the user's own history (`src/lib/forecast.ts`). It runs locally, costs nothing, and can be explained step by step. |
| **Passwords use scrypt; the login limit is stored in the database.** | scrypt is slow on purpose and salted. The 5-tries-per-15-minutes counter is in the database so it still works when a host runs several copies of the app. |
| **Demo mode.** | `BUDGIE_DEMO=1` swaps in an in-memory database of made-up data and turns off uploads, paid AI calls and account changes, so the app can be shown publicly without real data or keys. |
| **Profile pictures are built-in drawings.** | A picture is one of 16 small SVG drawings plus a color, stored as two short values. There is no file upload, so there is nothing to scan, resize or store, and nothing user-supplied is ever rendered as an image. |
| **Colors are six base values per palette.** | `scripts/build-palettes.mjs` writes `palettes.css`; borders, muted text and soft fills are mixed from the base colors in CSS, so a new palette is one line of data. |
| **Fonts are installed, not linked.** | Gabarito (headings, big numbers) and Atkinson Hyperlegible Next (text) come from npm packages, so the app makes no request to a font service. |
| **Layout adapts to the screen.** | Above 900px the menu is a sidebar. At 900px and below it becomes a strip along the top. At 760px and below, wide tables become stacked cards. The rules are in `src/app/responsive.css`. |

## Where things are
```
src/app/            pages and server actions ("(app)" needs a login)
src/proxy.ts        host check and security headers for every request
src/app/responsive.css   layout rules for tablets and phones
src/lib/db/         database layer; repo/ has one file per kind of data
src/lib/import/     bank CSV and statement-PDF import
src/lib/xlsx/       spreadsheet import
src/lib/ai/         what the AI may see, and the prompts
src/lib/forecast.ts heads-up math
src/lib/demo*.ts    demo mode
design/             alternative visual directions (static HTML, not part of the app)
tests/              Vitest tests
```

## Not done yet
- Passkey or two-factor login, and a login limit per IP address as well as per profile.
- An installable phone app (PWA).
- Browser-driven end-to-end tests in CI.
