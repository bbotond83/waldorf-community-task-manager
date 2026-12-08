# Performance test instructions — QA defect fixes

## Applicability

Not applicable. The requirements for this work set no performance target, and the test strategy is Minimal. The project's existing timing checks (for example `tests/database/directory-timing.test.ts`, which reads the redefined duty view) still run inside `npm run verify:local` and passed on the final code.

## Sources

- `../code-generation/code-generation-plan.md` (Testing Contract: no performance target)
- `../../inception/requirements-analysis/requirements.md` (non-functional requirements NFR1 to NFR5)
