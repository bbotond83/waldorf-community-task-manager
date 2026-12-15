# NFR Design Questions: free hosting

Settled already (not asked again): every target and decision in `construction/nfr-requirements/` (approved 2026-12-10, with review findings R-01 to R-06 accepted as open points for this design). The designs for those findings follow from the code and need no owner decision: the sign-in service's public key is read only by server code (`src/runtime/config.ts`, `src/identity/service.ts`) and never reaches the browser, so it is kept as a secret; the scheduled jobs get their own approval-free GitHub environment limited to `main`; the error-report route forwards only to this project's Sentry address with a size cap.

## Q1. [Privacy] Where Vercel's request logs are kept
Vercel keeps short request logs, which hold testers' IP addresses. Vercel is a US company and does not promise to keep these logs in the EU on the free plan; the database, sign-in and error reports stay in the EU. The privacy notice must say where each service keeps its data (review finding R-06). Moving the app to another free host is out of scope for this work.

A. Accept it and say it plainly in the privacy notice: Vercel's short request logs (IP addresses) may be kept outside the EU, under Vercel's data protection terms
B. Accept it, and also keep IP addresses out of the app's own error reports and logs entirely (already planned for error reports), noting Vercel's logs in the notice
X. Other (please specify)

[Answer]: A

## Consolidated Summary Confirmation

- Privacy notice: says plainly that Vercel's short request logs (IP addresses) may be kept outside the EU under Vercel's data protection terms; Brevo's location is stated after it is checked at account setup; database, sign-in and error reports stay in the EU. Error reports still never store IP addresses (already required, NFR3.4).
- Lockout bypass (R-02): the sign-in service's public key stays server-only and is handled as a secret, so the sign-in address cannot be used directly from outside; Supabase's own sign-in limits remain as a second line; a hosted check proves a direct sign-in attempt without the key is refused.
- Secrets (R-01, R-03): three places. The approval environment holds only what the release needs (database login through the pooler, Vercel token, Sentry upload token); a second, approval-free environment limited to `main` holds what the scheduled timed runs need (service key, SMTP login); Vercel holds what the running app needs. The uptime check needs no secret.
- Release environment (R-04): accepts runs from `main` only.
- Error-report route (R-05): forwards only to this project's Sentry address, refuses requests over a size cap, and works on signed-out pages such as sign-in.
- Uptime: the readiness address is extended with a cheap database query, so a paused database fails the check.

Does this all look correct before I generate the artifact?

- Looks correct
- Request changes

[Answer]: Looks correct
