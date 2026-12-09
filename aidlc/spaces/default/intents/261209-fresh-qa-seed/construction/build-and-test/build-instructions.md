# Build Instructions: Fresh QA stack seed

**Collaborator:** aidlc-quality-agent

## Dependencies

`npm ci` (the lockfile is authoritative). Node 24 as used by the repository. Docker for the local database stack.

## Environment

Load the local settings first, or the build fails with an invalid `APP_SESSION_SECRET` error:

- `source .env.database.local`, then export `APP_SESSION_SECRET` (any 32-byte hex), `APP_PUBLIC_URL=http://127.0.0.1:3000` and `SMTP_FROM`.
- Set `TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"` on the owner's Mac.
- Stop leftover app servers first: `pkill -f next-server`.

## Build and checks

- `npm run typecheck`, `npm run lint`, `npm run format:check`
- `npm run verify:local` (production build, tests, browser flows, privacy scan, evidence)

## Clean QA stack (the proof for this change)

1. `npm run qa:stop`
2. Move `.qa/runtime` into `.qa/archive/` and remove the database volume `supabase_db_waldorf-independent-qa`
3. `npm run qa:prepare` (prints the seed time and `Seed check passed`)
4. `npm run qa:browser` once

## Troubleshooting

- `QA_STATE_REFUSED`: the QA `sourceSha` changed while a stack exists; stop with the old value, archive the runtime, remove the volume, then prepare.
- `QA_SEED_DATA_MISSING`: the seed check found too few families or no future published week; the message names which, and the plan's date window (2026-09-01 to the 2027-07-01 changeover).
