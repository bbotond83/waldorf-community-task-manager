# NFR Requirements Questions: free hosting

Settled already (not asked again): about 20 testers; the free `.vercel.app` address; notices from the owner's free mailbox through Brevo; the app signs people out after 30 days without use; zero cost with accepted free-tier limits; no backups on the free plan (rebuild from migrations and the invented set); the hosted smoke check with a 3-second median page time (`inception/requirements-analysis/requirements.md`, NFR1 to NFR8). Security headers and a content security policy already exist in the app (`next.config.ts`, `proxy.ts`) and carry over unchanged.

## Q1. [Operations] How should we know the hosted site is up?
The free plans give no uptime promise, and today nothing checks the site between releases and the daily timed run. A small scheduled GitHub check could call the site's existing readiness address and fail (GitHub e-mails you) when the site or database does not answer. Each check also touches the database, which helps keep the free database from pausing.

A. No separate check: best effort; outages show up as failed timed runs or tester reports
B. A scheduled check every 6 hours; target: at least 95% of checks pass over 30 days (about 1.5 days of outage a month)
C. A scheduled check every hour; target: at least 99% of checks pass over 30 days (about 7 hours of outage a month)
X. Other (please specify)

[Answer]: B

## Q2. [Operations] How fast should the site be back after an outage you can fix?
For example a paused free database, or a bad release you roll back. You approve and fix things yourself, following the runbook, so the target should fit your own time.

A. Same day when noticed during waking hours, best effort
B. Within 2 days of being noticed
C. No target during the test phase
X. Other (please specify)

[Answer]: A

## Q3. [Operations] How should server errors on the hosted site be visible?
The free Vercel plan keeps the app's server logs only for about an hour, so an error a tester hits in the evening is usually gone by the next morning. A free error-reporting service would keep them longer, but it is one more company holding data about the test, named in the privacy notice, and it must be set up to strip personal details.

A. Accept the short logs: testers report problems, and the owner checks the Vercel logs soon after a report
B. Add a free error-reporting service, with personal details stripped and the service named in the privacy notice
X. Other (please specify)

[Answer]: B

## Q4. [Security] How long should the public GitHub run logs be kept?
The repository is public, so anyone can read the release, timed-run and check logs. They hold counts and step results only, never names or addresses. GitHub keeps them 90 days by default; shorter keeps less public history, longer is not possible.

A. Keep GitHub's default of 90 days
B. Shorten to 30 days
C. Shorten to 7 days
X. Other (please specify)

[Answer]: A

## Consolidated Summary Confirmation

- Uptime: a scheduled GitHub check calls the hosted readiness address every 6 hours and fails (GitHub e-mails you) when the site or database does not answer; target at least 95% of checks pass over 30 days. The check also helps keep the free database awake.
- Recovery: an outage you can fix (paused database, bad release) is fixed the same day it is noticed during waking hours, best effort, following the runbook.
- Errors: a free error-reporting service is added (assumed: Sentry's free plan in its EU region), with personal details such as e-mail addresses, cookies and form contents stripped before sending; it is named in the privacy notice, it becomes a fifth account you create yourself, and reaching its free quota is accepted like any other free-tier limit.
- Run logs: GitHub's default 90-day retention for the public release, timed-run and check logs.

Does this all look correct before I generate the artifact?

- Looks correct
- Request changes

[Answer]: Looks correct
