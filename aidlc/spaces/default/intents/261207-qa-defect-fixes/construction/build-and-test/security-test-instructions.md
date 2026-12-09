# Security test instructions — QA defect fixes

## Checks

The test strategy is Minimal, but NFR4 (privacy) and the new database rights call for these checks. All run inside `npm run verify:local` or the GitHub checks.

| Concern | Check |
|---|---|
| The cancellation reason is shown only to administrators who may decide the request (FR3.3) | `src/data/admin-port.test.ts`, `tests/browser/qa36-screen-fixes.spec.ts` |
| `family_restore` and `family_restore_window` callable only by a super admin of the family's own community; a group admin and another community's super admin are refused | "out of reach" cases in `tests/database/qa36-restore-window.test.ts` |
| Notices and e-mails reach only the family's own active parents | "out of reach" and "refused" cases in `tests/database/qa36-duty-notices.test.ts` |
| Every new or replaced function starts with `revoke all` and has only the intended grants | `tests/database/identity-catalogue.test.ts` |
| No real names or contact details in tests or records | privacy scan in `npm run verify:local` (`scripts/verification/privacy-allowlist.json`) |
| Static analysis and dependency scan | CodeQL and the dependency scan in the GitHub checks (high and critical findings block) |

## Sources

- `../code-generation/code-generation-plan.md` (Testing Contract)
- `../code-generation/code-summary.md` (grants of the new functions)
- `../../inception/requirements-analysis/requirements.md` (FR3.3, FR7.4, NFR4)
