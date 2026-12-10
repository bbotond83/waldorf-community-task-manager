# Requirements Analysis Questions: app-side sign-in lockout

Context from the code scan: the app already checks the lockout before sign-in (`src/identity/sign-in.ts`, keyed by the e-mail address) and records a wrong password afterwards. The Supabase password hook does the same per account, and it is the only part that (a) also protects direct calls to the sign-in service and (b) is safe when several wrong passwords arrive at the same moment. These questions decide how the app takes over both jobs.

## Q1. [Product owner] What happens to the Supabase password hook

Your request says the hook "can stay for local use until hosting is decided". Keeping it means your computer runs two lockouts while the hosted app runs one, so local tests would not show how the hosted app behaves.

A. Remove the hook now (new database change file and config), so your computer behaves exactly like the hosted app will
B. Keep the hook on your computer for now; make the app-side lockout complete on its own and remove the hook in the hosting work
X. Other (please specify)

[Answer]: A

## Q2. [Security] Calls that go straight to the sign-in service

Without the hook, someone who obtains the server-only key could call Supabase's sign-in service directly and skip the app's lockout. Supabase's own limit (currently 30 sign-in attempts per time window per address, set in `supabase/config.toml`) would be the only brake.

A. Accept this for the test phase: the key stays server-only, keep Supabase's limit as it is, and record the risk
B. Also tighten Supabase's own sign-in limit (a free settings change) so a direct attacker gets far fewer tries
C. Require a CAPTCHA on the sign-in screen (Supabase supports free ones), so direct calls also need a solved puzzle; this adds screen work
X. Other (please specify)

[Answer]: B

## Q3. [Developer] Several wrong passwords at the same moment

Today the app checks the count, then calls sign-in, then records the failure, with nothing in between, so 20 wrong passwords sent at the same moment can all get through the check.

A. One database step that checks the count and reserves the attempt under a lock before sign-in is called; a successful sign-in then clears it (no attempt can slip past the limit)
B. Keep check-then-record, but have the record step lock and re-check (a few extra attempts may still slip through in a burst)
X. Other (please specify)

[Answer]: A

## Q4. [Security] Follow-up to Q2: how far to tighten Supabase's sign-in limit

You chose to tighten Supabase's own limit (Q2: B). That limit counts sign-in requests per sending address over 5 minutes, and every real parent's sign-in reaches Supabase from the app's server, so they all share one count. Today the app already shows "too many attempts, try again later" when the server's address hits the limit. Tightening it too far would lock out everyone at busy moments (for example when an invitation e-mail goes to all families at once).

A. Lower it moderately (from 30 to 15 per 5 minutes): about 3 sign-ins a minute for the whole community, which is enough for a test phase
B. Keep 30 after all and rely on the server-only key (same as Q2: A)
C. Lower it hard (to 5 per 5 minutes), accepting that parents may sometimes see "try again later"
X. Other (please specify)

[Answer]: B

## Consolidated Summary Confirmation

- Q1: Remove the Supabase password hook now (new database change file plus config change), so the local setup behaves like the hosted app.
- Q2 + Q4: Keep Supabase's own sign-in limit at 30 per 5 minutes (tightening it would throttle all parents together, because their sign-ins share the server's address). Calls straight to the sign-in service rely on the server-only key; the remaining risk is recorded.
- Q3: One database step checks the count and reserves the attempt under a lock before sign-in is called; a successful sign-in clears it, so no attempt can slip past the limit of 5 wrong passwords in 15 minutes.

Does this all look correct before I generate the requirements artifact?

- Looks correct
- Request changes

[Answer]: Looks correct
