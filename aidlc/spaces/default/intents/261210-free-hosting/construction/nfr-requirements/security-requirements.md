# Security and Privacy Requirements: free hosting

## Sources

- Inception requirements: `inception/requirements-analysis/requirements.md` (NFR2 Security, NFR3 Privacy, FR2, FR4, FR5, FR7, FR8, FR10)
- Technology stack: `aidlc/spaces/default/codekb/waldorf-community-task-manager/technology-stack.md`
- Owner answers for this stage: `construction/nfr-requirements/nfr-requirements-questions.md` (Q3 error reporting, Q4 log retention)
- Code read: `next.config.ts` (security headers), `proxy.ts` (per-request content security policy with a nonce), `app/api/readiness/route.ts`
- Team practices: `aidlc/spaces/default/memory/team.md` (Code Style, Deployment)

Functional Design does not run in the infra scope, so there is no functional spec or rules file to read; the requirements and the code knowledge base are the context.

## Threat summary

The hosted site is public on a `.vercel.app` address, the repository and its run logs are public, and about 20 testers hold real accounts identified by their own e-mail address. The main threats are:

| Threat | Where | Requirement |
|---|---|---|
| A secret leaks through the public repository, a run log or a build | GitHub, Vercel build | NFR2.1, NFR2.6, NFR2.7 |
| The Supabase service key reaches a browser | App bundle | NFR2.2 |
| A preview build or fork pull request gets hosted keys and changes hosted data | Vercel, GitHub Actions | NFR2.8, NFR2.9 |
| Someone other than the owner releases to the hosted site | GitHub environment | NFR2.4 |
| The hosted database drifts from the reviewed migration files | Supabase | NFR2.3 |
| Password guessing or sign-in flooding | Sign-in | NFR2.10, NFR2.11 |
| A forgotten session stays usable forever on the free plan | Sessions | NFR2.12 |
| Personal data leaks into public logs or the error-reporting service | GitHub, Vercel, Sentry | NFR3.1, NFR3.4, NFR3.5 |
| A vulnerable dependency or action is introduced | CI | NFR2.5, NFR2.13 |

## Security requirements (NFR2)

| ID | Requirement | Pass/fail check |
|---|---|---|
| NFR2.1 | The hosted database password, Supabase service key, session secret (`APP_SESSION_SECRET`), SMTP login and the error-reporting upload token live only in GitHub's environment secrets and the providers' secret settings. None appears in the repository, a run log, a build output or a client bundle. | Secret scanning stays green; a search of the built client bundle for each secret's name and value finds nothing; run logs show secrets masked. |
| NFR2.2 | The Supabase service key is read only by server code and the release and timed-run workflows; it never reaches the browser. | Client bundle search finds no service key; the variable is not prefixed for client exposure (`NEXT_PUBLIC_`). |
| NFR2.3 | The hosted database's row-level security, grants and named functions are produced only by the repository's migration files, applied by the approved release run. No manual schema change is made in the Supabase dashboard. | After a release, the hosted smoke check reports the latest migration applied, and a schema comparison against a fresh local database shows no difference in policies, grants or functions. |
| NFR2.4 | Only the owner can approve a release: the protected GitHub environment has the owner as its single required reviewer, and self-review is allowed only for the owner. | Environment settings show one required reviewer; a run started by anyone else waits for the owner. |
| NFR2.5 | Secret scanning, SAST and dependency scanning keep blocking merges on high and critical findings, as today. | `Validate` stays required on `main`; a planted high finding blocks a test pull request. |
| NFR2.6 | Each hosted secret is held in exactly one GitHub environment (the protected release environment) or in the provider that uses it; workflows that do not need a secret cannot read it. The scheduled timed-run and uptime-check jobs get only the secrets they need. | Workflow files declare secrets per job; the uptime check holds no database or service secret. |
| NFR2.7 | A secret is rotated when it may have leaked and at the end of the test phase. The runbook (NFR8) lists how to rotate each one. | Runbook section exists for each secret named in NFR2.1. |
| NFR2.8 | Vercel's git-triggered deploys and preview deployments are off (FR2.8). Hosted keys are set only for the Production environment in Vercel, never for Preview or Development. | Vercel project settings show no git integration deploys and no hosted keys outside Production. |
| NFR2.9 | Workflows that hold hosted secrets never run on `pull_request` from forks or with `pull_request_target`; they run only on `main` (release), on schedule, or by hand (`workflow_dispatch`, which requires write access). | Workflow triggers reviewed; a fork pull request run shows no access to environment secrets. |
| NFR2.10 | The app-side sign-in lockout (5 wrong passwords in 15 minutes, FR4.3) works on the hosted site. The Supabase password-verification hook is not enabled on the hosted project (it is a paid feature and the app now owns the lockout). | Hosted smoke or owner check: a sixth wrong password within 15 minutes is refused with the lockout message. |
| NFR2.11 | The hosted sign-in settings match the local `supabase/config.toml`: sign-ups off, minimum password length 8 with letters and digits, refresh-token rotation on, and the same per-window limits for e-mails sent, token refresh, sign-in and token verification. Site address and allowed return addresses are the hosted address only. | A settings checklist in the runbook is ticked at setup; an attempt to sign up on the hosted site is refused. |
| NFR2.12 | The app signs a person out after 30 days without use, on the server as well as in the browser (FR5). | Tests prove the cut-off on the local stack; the same code runs hosted (FR5.4). |
| NFR2.13 | New workflows pin every action to a full commit SHA and declare least permissions (default `contents: read`; deploy permissions only in the release job). New runtime dependencies (for example the error-reporting SDK) are pinned to exact versions and added to `tests/unit/dependency-pins.test.ts`. | Pin check and dependency-pin test pass. |
| NFR2.14 | The existing security headers (`next.config.ts`) and the per-request content security policy (`proxy.ts`) apply unchanged on the hosted site. Error reporting from the browser goes through a same-site route of the app, so the policy does not need to allow a third-party address. | Hosted response headers include the same headers and policy as local; the browser console shows no policy violations on the critical flow. |
| NFR2.15 | The hosted site asks search engines not to index it (a `noindex` signal on every page), because it is a private test. | Hosted pages return the `noindex` signal. |

## Privacy requirements (NFR3)

| ID | Requirement | Pass/fail check |
|---|---|---|
| NFR3.1 | The hosted site holds invented data only, except each tester's own e-mail address (FR8.1). No real person's name or contact details appear in the repository, workflow records or run output. Release, timed-run and uptime-check logs hold counts and step results only. | Privacy scan stays green; a sample of run logs shows no address, name or server text. |
| NFR3.2 | Database and sign-in data stay in the EU (Supabase, Frankfurt). Google (Gmail) holds tester e-mail addresses and sent notices; Vercel holds request logs; the error-reporting service holds error reports. The privacy notice (FR7.4) names each of these services and what it holds, including the error-reporting service. | The notice text lists Supabase, Gmail, Vercel, GitHub and the error-reporting service. |
| NFR3.3 | At the end of the test phase, all hosted data can be deleted: the Supabase project data, the Gmail app password, the error-reporting project, and Vercel deployments. The runbook lists each step. | Runbook end-of-test section covers every service named in NFR3.2. |
| NFR3.4 | Error reports are sent with personal details removed before they leave the app: no e-mail addresses, names, cookies, request bodies, form contents or session tokens; IP address storage is turned off in the service's project settings; session replay is not used. | A test sends a sample error carrying an e-mail address and a cookie, and the report the SDK would send contains neither. |
| NFR3.5 | The error-reporting project stores data in an EU region. | Project settings show the EU data region. |
| NFR3.6 | GitHub run logs keep the default 90-day retention (owner answer Q4). | Repository Actions settings show 90 days. |

## Out of scope for this stage

- Real families' data, backups and a full data protection review: these belong to the later real-data work (requirements.md, Out of scope).
- How each check is built: NFR Design and Infrastructure Design decide the mechanisms.
