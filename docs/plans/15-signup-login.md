# Plan: #15 Sign up, log in, and log out with email and password

## Context

US-7: users sign up so their restorations are saved to an account. This also finishes the login half of #19: the limiter from PR #40 gets wired into the login route. This branch starts from `feat/19-rate-limits`, so its diff includes #40 until that merges. Weiyi is working on #8, #13 and #14. #15 doesn't depend on them.

**Acceptance criteria (issue #15, PRD FR-7, plus #19's login criterion)**

1. Signup asks for name, email, and password. Restoring without an account stays available.
2. Email must be valid and unique, ignoring case. Password must be at least 8 characters.
3. Passwords are hashed with bcryptjs (cost 12) and never stored or logged in plain text.
4. Signup and login set a signed JWT in an httpOnly, secure, same-site cookie that expires after 7 days.
5. Failed login shows a generic "Invalid email or password" message.
6. Logout clears the session cookie.
7. (#19) At most 5 failed login attempts per email per 15 minutes.

**Explore findings**

- **Already in place:**
  - `users` table (name, email, password_hash), with a unique index on `lower(email)` (migration 0000). No schema change is needed.
  - `jose` and the visitor-token pattern (`src/lib/session/visitor-token.ts`), with the `unfade:visitor` audience reserved so a login token can't be used as a visitor token, or the other way round.
  - `Owner` already has a `user` branch, and every ownership query handles it.
  - The login limiter: `beginLoginAttempt` and `loginSucceeded` (PR #40).
- **Missing:** no auth code, routes, pages, or header. **`bcryptjs` isn't installed (needs approval).**
- **bcrypt's 72-byte limit:** bcrypt ignores everything after the first 72 bytes of a password (bcryptjs README). Two long passwords that share their first 72 bytes would both log in. The schema caps passwords at 72 UTF-8 bytes and says so.
- **Login CSRF:** a cross-site form can POST a JSON-looking `text/plain` body without a preflight, and that could log a victim into the attacker's account. The auth routes accept only `Content-Type: application/json`. A cross-site page can't send that without a CORS preflight, and we allow no cross-origin requests.
- **The upload route (#8)** should use the logged-in user as the owner and only fall back to `ensureVisitorSession`. I'll note this on the PR for Weiyi.

## Approach

1. **Dependency:** `bcryptjs@^3` (runtime). It has its own types and no dependencies.
2. **Validation (`src/lib/validation/auth.ts`, shared with the forms):**
   - `signupSchema`:
     - `name`: trimmed, 1 to 100 characters.
     - `email`: trimmed, valid per `z.email()`, at most 254 characters, lowercased for storage.
     - `password`: at least 8 characters and at most 72 UTF-8 bytes.
   - `loginSchema`: email plus a non-empty password, with no length rules. The rules are checked at signup, and login answers the same generic message either way.
3. **Passwords (`src/lib/auth/password.ts`, `server-only`):**
   - `hashPassword` uses cost 12.
   - `verifyPassword` checks a password against a stored hash.
   - `DUMMY_HASH` is checked when no user has that email, so login takes as long for unknown emails as for known ones.
4. **User token (`src/lib/session/user-token.ts`, pure):**
   - HS256, signed with `SESSION_SECRET`.
   - `aud: "unfade:user"`, `sub`: the user id, and a 7-day `exp`.
   - Verification rejects other algorithms, the visitor audience, and tokens missing `exp` or `sub`, the same way visitor tokens do.
5. **Session (`src/lib/session/request-owner.ts`):**
   - `USER_COOKIE = "unfade_session"`.
   - `getOwnerFromCookies` and `getRequestOwner` return the user first, then fall back to the visitor.
   - `userSessionCookie(userId)` uses httpOnly, `secure` in production, `sameSite: "lax"`, `path: "/"`, and a 7-day `maxAge`. `clearedUserCookie()` has the same name and path with `maxAge: 0`.
6. **DB (`src/lib/db/users.ts`):**
   - `insertUser` returns the user, or throws `EmailTakenError` on a unique violation. The database decides, so two simultaneous signups can't both win.
   - `findUserByEmail` matches on `lower(email)`, which uses the existing index.
7. **Services (`src/lib/auth/`):**
   - `signUp` hashes the password, inserts the user, and returns `{ ok, user }` or `{ ok: false, code: "email_taken" }`.
   - `logIn` returns `{ ok, user }`, `{ ok: false, code: "invalid_credentials" }` or `{ ok: false, code: "rate_limited", retryAfterSeconds }`:
     - It calls `beginLoginAttempt` before bcrypt.
     - On a correct password it calls `loginSucceeded`.
     - An unknown email still verifies against `DUMMY_HASH` and counts as a failure.
8. **Routes (thin, Node runtime):**
   - `POST /api/auth/signup`: 201 plus the cookie. Errors: 400 `invalid_request` with the field message, 409 `email_taken`, 415 if the body isn't JSON.
   - `POST /api/auth/login`: 200 plus the cookie. Errors: 401 `invalid_credentials` ("Invalid email or password"), 429 with `Retry-After`, 400, 415.
   - `POST /api/auth/logout`: 204, clears the cookie. It doesn't touch the visitor cookie.
   - Responses carry only `{ user: { id, name } }`, never the hash or email, plus `no-store`.
9. **UI:**
   - `/signup` and `/login` pages with client forms: labelled fields, inline errors in `role="alert"`, a disabled submit while sending, and links to each other.
   - On success, `router.push("/")` and `router.refresh()`.
   - A small `SiteHeader` (a Server Component in the layout) shows "Log in" and "Sign up", or a "Log out" button (client) that posts and refreshes.
   - The pages are mobile-first at 375px and use theme tokens.
10. **Visitor work isn't moved into the account.** FR-6 says visitor restorations aren't saved to history, so a visitor who signs up mid-flow keeps their visitor cookie, but the photo page now resolves them as the user. See question 2.

## Files

- `package.json` and `package-lock.json`: `bcryptjs`.
- `src/lib/validation/auth.ts` and its test (new).
- `src/lib/auth/password.ts`, `sign-up.ts`, `log-in.ts`, `auth-routes.ts`, plus tests (new).
- `src/lib/session/user-token.ts` and its test (new). `request-owner.ts` and its test (modified).
- `src/lib/db/users.ts` and its test (new).
- `src/app/api/auth/{signup,login,logout}/route.ts` (new), with route tests.
- `src/app/(auth)/signup/page.tsx`, `src/app/(auth)/login/page.tsx`, `src/components/auth-form.tsx`, `site-header.tsx`, `logout-button.tsx`, plus tests (new). `src/app/layout.tsx` (modified).
- CLAUDE.md decision 7 (the user cookie name and precedence) and `.env.example` (`SESSION_SECRET` now signs the login cookie).

## Review focus

1. **No account enumeration through login:** an unknown email and a wrong password get the same status, body, and bcrypt work. _Tests: log-in "answers an unknown email exactly like a wrong password", "still runs bcrypt for an unknown email"._
2. **Token separation:** a visitor token can't log in as a user, and a user token can't act as a visitor. `alg: none`, expired, and forged tokens are rejected.
3. **The 72-byte cap** stops truncated-password logins. _Test: validation "rejects a password longer than 72 bytes"._
4. **Login rate limit:** the 6th failure is refused before bcrypt runs, and successes don't count.
5. **CSRF:** non-JSON bodies are refused with 415.
6. **No plain-text password** in the DB, in responses, or in errors. _Tests check the stored hash starts with `$2` and that response bodies never contain the password or the hash._

## Questions for you

1. **New dependency `bcryptjs@^3`:** it's in the CLAUDE.md stack. OK to add?
2. **A visitor who signs up mid-flow:** should their visitor photos move into the new account?
   - **Recommendation: no**, for this PR. FR-6 says visitor restorations aren't saved to history, and moving them would change what #16 shows.
   - The visitor cookie stays, but a logged-in user is resolved as the user, so the visitor's photo page then returns 404 until they log out.
   - If you'd rather keep that work, it's one `UPDATE` on signup and login, and I'd add it as a follow-up issue.
3. **Signup reveals that an email is registered** (409 "An account with this email already exists"). That's the usual UX, and FR-7 requires unique emails. The alternative (always "check your email") needs email sending, which is a PRD non-goal.

## Out of scope

- Moving visitor photos into the account (question 2).
- Route protection in middleware: there's nothing private to protect yet. "My photos" (#16) adds it.
- Rate-limiting signup (not in FR-7).
- Password reset and email verification (PRD non-goals).

## Commit sequence

1. `docs(auth): add plan for signup, login, and logout (#15)`
2. `chore(auth): add bcryptjs (#15)`
3. 🔴/🟢 validation schemas (#15)
4. 🔴/🟢 password hashing (#15)
5. 🔴/🟢 user token and cookie resolution (#15)
6. 🔴/🟢 users repo (#15)
7. 🔴/🟢 `signUp` and `logIn` services, including the login rate limit (#15)
8. 🔴/🟢 auth routes (#15)
9. 🔴/🟢 forms, pages, header, and logout (#15)
10. 🔵 refactor and docs
