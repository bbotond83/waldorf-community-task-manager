# Local Acceptance Runbook

## Environment

1. Use Node 24.x and npm 11.x (`nvm install 24 && nvm use 24`).
2. Start the real local Supabase stack and load its settings as described in `README.md`. The synthetic runtime and profile picker have been removed.
3. Run `npm ci` from a fresh checkout and `npx playwright install chromium firefox` when browser binaries are absent.
4. Run `npm run verify:local` only on a disposable development stack: database phases can empty its `public` schema. For independent QA that preserves the existing developer data, use `npm run qa:prepare` and [the separate QA runbook](independent/RUNBOOK.md).

The command performs locked local installation-independent acceptance and calls only loopback. For a literal clean-install rehearsal, remove or relocate `node_modules` outside the repository, run `npm ci`, then execute the command. Do not add real credentials or personal data.

### macOS browser execution

Run browser verification from a terminal with permission to launch native applications. When running through Codex, request execution outside its filesystem/process sandbox for `npm run test:browser` or `npm run verify:local`; a sandboxed launch can abort Firefox during application registration and deny Chromium's Mach service registration.

On macOS, the Firefox project writes `waldorf-application.ini` beside the bundled browser's resources in Playwright's browser cache and selects it with `XUL_APP_FILE`. This keeps Gecko's application-data directory separate from personal Firefox data and addresses the macOS 27 startup hang tracked in [Playwright issue #42768](https://github.com/microsoft/playwright/issues/42768). The bundled browser executable and its sandbox settings remain intact. Install the browser revision matching the locked Playwright package before running verification. A launch failure remains a failed check; do not report skipped browser tests as passed.

## Next ESLint dependency override

The scoped npm override replaces `fast-glob` inside `@next/eslint-plugin-next` with
`tinyglobby@0.2.17`. This removes the unpatched `braces` dependency affected by
[GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm).
Next's plugin uses this dependency for synchronous directory glob matching;
`tests/unit/eslint-glob-compatibility.test.ts` checks that matching and the internal
link lint rule still work. Remove the override when the upstream plugin provides
a dependency chain without this vulnerability, then repeat verification.

## Profile routes

- Parent: `/szulo/feladatok`, `/szulo/ertesitesek`, invitation/authentication entry.
- Kindergarten teacher (Óvónő): `/teacher/schedule` with scoped filters and generic denials.
- Group Administrator: `/admin`, records/tasks/approvals/archive; direct import is denied.
- Super Administrator: organization-wide administration and governance/revocation.

Sign in with the appropriate fictitious seeded account. Browser automation uses the real local Auth and database services, with separate browser-project worker schemas. Historical synthetic reports describe the retired runtime only.

## Result interpretation

- `PASS`: a mandatory local scenario actually ran against the current SHA/fixture/manifest and exited successfully.
- `FAIL`: a mandatory local command or scenario ran and failed; acceptance stops.
- `OUTSTANDING`: Safari or a real Supabase/provider/Vercel target was not executed. Synthetic success cannot upgrade it.

Reports are `verification/reports/local-acceptance.json`, `local-acceptance.md`, and `outstanding-targets.md`. Missing, duplicate, stale, mismatched, privacy-unsafe, or linked-target `PASS` evidence fails aggregation.

## Safari and linked targets

On supported Apple hardware, record Safari desktop and mobile Safari entry/navigation, Parent signup, Teacher tracking read/denial, Administrator approval, validation, keyboard/focus, and accessibility outcomes with browser/version/device metadata. Real Supabase auth/RLS/object/revocation/transactions, durable scheduler/provider delivery, and Vercel preview/staging remain a future approved repeat set. Do not run deployment commands as part of this runbook.
