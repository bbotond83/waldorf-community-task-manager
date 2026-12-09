# Build Instructions: QA retest findings

**Collaborator:** aidlc-quality-agent

## Prerequisites

- Node from `.nvmrc`; `npm ci` from `package-lock.json`.
- Local settings loaded: `source .env.database.local`, then export `APP_SESSION_SECRET`, `APP_PUBLIC_URL=http://127.0.0.1:3000` and `SMTP_FROM`.
- `export TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"` and `pkill -f next-server` before the full check.

## Build commands

```bash
npm run typecheck
npm run build
```

`npm run verify:local` runs the production build as one of its steps.

## Build verification

- `npm run typecheck`, `npm run lint`, `npm run lint:css` and `npm run format:check` finish with no findings.
- The QA stack builds the frozen commit in its own directory (`npm run qa:prepare`).

## Troubleshooting

- `QA_STATE_REFUSED` after moving `sourceSha`: stop the QA stack, archive `.qa/runtime/` and remove the QA database volume, then `qa:prepare` (see `verification/independent/RUNBOOK.md`).
- `database-identity` fails on the address: `APP_PUBLIC_URL` must be `http://127.0.0.1:3000`.
