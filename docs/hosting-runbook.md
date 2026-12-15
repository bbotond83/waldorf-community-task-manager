# Hosting runbook (Piece 1)

This runbook sets up and runs the one hosted test site. It holds no secrets and no real names. Every secret is typed
into the provider's own page or into GitHub's secret store, never into the repository. The hosted site holds invented
data only. Piece 2 adds the privacy and error-reporting sections.

## 1. Provider setup checklist

Create everything on free plans. When a free limit is reached, accept it; never upgrade.

### Supabase (Free plan, Frankfurt region)

1. Create a project in the Frankfurt region. Keep the database password in your password manager only.
2. Authentication: sign-ups off; copy the password rule, refresh-token rotation and rate limits from `supabase/config.toml`;
   leave the password-verification hook off (the app owns the lockout).
3. Custom SMTP: Gmail (see below), so password-reset mail goes through the same service.
4. Site URL and redirect URLs: the Vercel address.
5. Data API: expose only the `public` schema.
6. Note: the project address, the public (anon) key, the service key, and the **session pooler** connection string
   (the direct address is IPv6-only and GitHub runners cannot reach it).
7. Database settings, SSL configuration: download the certificate (a `.crt` text file that starts with
   `-----BEGIN CERTIFICATE-----`). Its whole content becomes the `DATABASE_CA_CERT` variable. It is public, not a secret.
   Without it the release stops at `step=connect`, because Supabase signs its own certificate; never turn verification off.

### Gmail (free SMTP)

Brevo and similar services refuse or spam-filter mail from a free Gmail address, so the app sends through Gmail itself.

1. Use a Google account you control. Turn on 2-Step Verification (Google account, Security).
2. Create an app password (Google account, Security, App passwords). Keep it in your password manager only.
3. Server `smtp.gmail.com`, port `587` (STARTTLS). `SMTP_USER` and `SMTP_FROM` are both your Gmail address: Gmail replaces any other
   sender address. About 500 e-mails a day are allowed.

### Vercel (Hobby plan)

1. Create a project, **do not connect Git** (`vercel.json` also turns automatic deploys off). Function region `fra1`, Node 24.
2. Production values only (Preview and Development stay empty): `APP_SESSION_SECRET` (a long random value), `SUPABASE_URL`,
   `SUPABASE_ANON_KEY` (treated as a secret), `SUPABASE_SERVICE_ROLE_KEY` (required, secret: without it
   nobody can sign in, although the readiness address still answers ready),
   `APP_PUBLIC_URL` (the Vercel address), `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, `SMTP_USER`, `SMTP_PASSWORD`, `DATABASE_SCHEMA=public`.
3. Create a token with an expiry date at the planned end of the test phase, limited to your own account.
4. Note the project id and the account (or team) id.
5. Deploy only through the release workflow. A deployment made by hand in Vercel's page is against the team rule.

### GitHub

**Create both environments, restricted to the `main` branch, before merging the hosting work.** A workflow that names a
missing environment would otherwise create it without that restriction.

- `hosted-release`: you as the only required reviewer; "prevent self-review" off.
- `hosted-scheduled`: no reviewer.

Place each value exactly here (one copy per consumer):

| Value                                                                 | `hosted-release`              | `hosted-scheduled` | Repository variable      |
| --------------------------------------------------------------------- | ----------------------------- | ------------------ | ------------------------ |
| `DATABASE_URL` (pooler string; `sslmode=require` is added if missing) | secret                        |                    |                          |
| `DATABASE_CA_CERT` (Supabase certificate, public)                     | variable                      |                    |                          |
| `VERCEL_TOKEN`                                                        | secret                        |                    |                          |
| `SMOKE_EMAIL`, `SMOKE_PASSWORD` (invented smoke account)              | secret                        |                    |                          |
| `SMOKE_LOCKOUT_EMAIL` (second invented account, never signed in)      | secret                        |                    |                          |
| `SUPABASE_SERVICE_ROLE_KEY`                                           | secret (first-admin workflow) | secret             |                          |
| `SMTP_PASSWORD` (Gmail app password)                                  |                               | secret             |                          |
| `SMTP_FROM` (your sender address), `SMTP_USER` (your Gmail address)   |                               | **secret**         |                          |
| `SUPABASE_URL`                                                        | variable                      | variable           |                          |
| `APP_PUBLIC_URL`                                                      | variable                      | variable           | also here (uptime check) |
| `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`                                  | variable                      |                    |                          |
| `SMTP_HOST`, `SMTP_PORT` (587), `DATABASE_SCHEMA` (`public`)          |                               | variable           |                          |
| `HOSTED_RELEASE_ENABLED`                                              |                               |                    | the switch (section 2)   |

"secret" and "variable" mean an environment secret or variable of that environment. **Never store a personal address as a
variable:** the repository is public, and GitHub prints variables in the run log; only secrets are masked. The uptime
workflow has no environment, so `APP_PUBLIC_URL` is also a repository variable. No repository-level secrets exist.

## 2. Switching releases on

Nothing hosted runs until the repository variable `HOSTED_RELEASE_ENABLED` is exactly `true`: not the release, not the
three timed runs and not the uptime check (their runs show as skipped, and no failure e-mails arrive). Set it in Settings,
Secrets and variables, Actions, Variables. Set it to anything else to pause all of them. Switch it on only when section 1
is complete.

Also in Settings, keep the branch rule that requires the `Validate` check on `main`, and turn on "require branches to be up
to date before merging": the release refuses a merge whose files differ from the files `Validate` checked.

## 3. First release and the walking-skeleton check

1. Set `HOSTED_RELEASE_ENABLED` to `true`; start "Hosted release" by hand on `main` (or merge a pull request).
2. When the run waits, review it and press the approve button of `hosted-release`.
3. The run applies the migrations, deploys, checks that the latest migration is applied and runs the smoke check.
   **On the very first release the run ends red at the smoke check**: the smoke accounts do not exist yet, so the check
   stops on the missing settings before running any step. The migrations and the deploy are already done.
4. Do section 4, then start "Hosted release" again and approve it; now the whole run should be green.
5. Walking-skeleton slice, in order: migrations applied; app deployed; first admin created; smoke account signed in;
   one notice e-mail delivered through Gmail by a hand-started "Timed run deliver"; one scheduled timed run completed.

## 4. First admin and the smoke accounts

**Check the organization name and your address twice before you approve:** neither can be changed afterwards.

1. Start "Hosted first admin" by hand with an **invented** organization name and your address; approve it. The address
   is masked in the log before any step receives it. The command creates the organization if the database has none, then
   the super admin. Running it again with the same name is safe; a different name is refused, so a typo cannot create a
   second organization. (The organization name itself is visible in the public log.)
2. The account gets a random password nobody sees: open the app's "Elfelejtett jelszó" page and set your own. The command
   refuses when a super admin already exists.
3. Sign in and invite two invented accounts through the app's invitation flow (inboxes you control): the smoke account and
   the lockout account. Store their logins in `hosted-release`. Never sign the lockout account in.

**If the name or address was mistyped** (also when the run failed after creating the organization): later runs refuse
to correct it. Start again with an empty database while it still holds nothing: delete the Supabase project, then
follow section 9 to rebuild it. Do not edit rows by hand.

## 5. Approving a release and rolling back

- Approve: open the waiting run and press approve. Only the newest waiting release is kept.
- Roll back the app: in Vercel's Deployments page, promote the previous production deployment. It works only while that
  deployment still matches the database (migrations are forward-only). A database problem is fixed with a new migration,
  released and approved like any other change.

## 6. Recovering a deployment without metadata

The release refuses when the current production deployment has no `githubCommitSha`, or when Vercel's answer has no list of
deployment targets at all (the answer's shape is not what the guard expects; report it before changing anything). In Vercel's Deployments page promote the
most recent deployment that the release workflow made (it carries the metadata). If the workflow never made one, delete the
deployments in Vercel's page; the project then has none and the first-release rule applies. No override exists.

## 7. Schedules

- Schedules stop after 60 days without repository activity. Re-enable them in the Actions tab of each timed workflow.
- Run a timed run by hand: Actions, pick "Timed run daily", "Timed run Friday noon" or "Timed run deliver", run workflow.
  A hand start always goes on; scheduled lines are checked against Budapest time.

## 8. Rotating each secret

For each secret: create the new one at its provider, replace every copy in the table in section 1, then confirm.

| Secret                            | Created at   | Copies                                                                                                                     | Confirm                                     |
| --------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Database password                 | Supabase     | `DATABASE_URL` in `hosted-release`                                                                                         | Run "Hosted release" (migration check step) |
| `SUPABASE_ANON_KEY` / service key | Supabase     | Vercel Production; `SUPABASE_SERVICE_ROLE_KEY` in both environments                                                        | Release, then smoke check                   |
| `APP_SESSION_SECRET`              | you (random) | Vercel Production                                                                                                          | Everyone signs in again; smoke check        |
| Gmail app password                | Google       | `SMTP_PASSWORD` in Vercel and `hosted-scheduled` (with `SMTP_USER` and `SMTP_FROM` if they change); Supabase SMTP settings | Hand-start "Timed run deliver"              |
| Vercel token                      | Vercel       | `VERCEL_TOKEN` in `hosted-release`                                                                                         | Release                                     |
| Smoke accounts                    | the app      | `hosted-release`                                                                                                           | Smoke check                                 |

## 9. Database paused or lost

The free database pauses after about seven days of low activity and has no backups. Restore a paused database in Supabase's
page, then run the uptime workflow. To rebuild a lost database: create a new project, update the values above, run a release
(migrations rebuild the schema), then section 4 again. Hosted data is invented, so nothing real is lost.

## 10. Counting the uptime SLO

The uptime workflow runs every six hours; each green run is one successful check. The share of green runs over the 30 most
recent days (about 120 runs) is the measured uptime. A red run e-mails you.

## 11. End of the test phase

Delete, in this order: the Supabase project data, the Gmail app password (revoke it in your Google account), the Vercel deployments and project, then the GitHub
environments' secrets. Set `HOSTED_RELEASE_ENABLED` to `false` first.
