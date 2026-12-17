# Security, in plain language

Budgie holds personal financial data, so it was designed assuming someone will try to get in.

## What I'm protecting
1. Each person's transactions, balances and goals.
2. Their passwords and login sessions.
3. My API keys (Anthropic, Gemini) and database token.

## Who might attack, and what stops them
| Attack | What stops it |
|---|---|
| **Guessing a password** | 5 tries per profile every 15 minutes. The same limit applies to "change password", "remove password" and "delete profile", so those forms can't be used to guess either. Passwords are hashed with scrypt, so a stolen database can't be reversed. |
| **Stealing a login cookie from the database** | Only a hash of each session token is stored. Cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` when hosted. Changing the password ends all other sessions. |
| **One user reading another user's data** | Every query includes the logged-in profile's id; tests try to read other profiles' rows by guessing ids. Entries shared with you can be disputed but not edited. |
| **SQL injection** | All queries use parameters; user input is never glued into SQL. |
| **Malicious website talking to the app** | Strict Content-Security-Policy, no framing (clickjacking), `nosniff`, no referrer. Forms are protected by Next.js' origin check. |
| **"DNS rebinding" (a website pointing its domain at my computer)** | The app only answers requests addressed to `localhost`, home-network addresses or names I allow (`src/proxy.ts`). |
| **Spreadsheet formulas in exported files** | Cells starting with `=`, `+`, `-`, `@` are neutralised on export. |
| **Giant uploads** | 15 MB per file; passwords capped at 256 characters. |
| **Prompt injection through bank text** | The AI is told bank text is data, and its answers are validated against the user's own categories. It only ever receives totals, so there is little to steal. |
| **Leaked keys** | Keys live in `.env.local` (git-ignored, permission 600). The public demo ignores all keys. |
| **Someone on the Wi-Fi** | `npm run serve:lan` forces a password on every profile and uses HTTPS with a private certificate authority. |

## Known trade-offs (I'd rather say these than hide them)
- The login screen lists profile names ("Who's using Budgie?").
- The guessing limit is per profile, so someone who knows a name can lock that profile for 15 minutes at a time.
- No two-factor login yet.

## Reporting a problem
Open an issue on the repository, or email the owner listed on the GitHub profile. Please don't post exploits publicly first.
