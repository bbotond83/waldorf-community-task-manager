# Security Test Instructions

Sources: `code-generation-plan.md`, `unit-test-instructions.md`, `code-summary.md`.

- Access rules of the changed function: the database tests (refused and out-of-reach cases).
- Dependencies: `npm audit` (target: 0 findings, or each one accepted by the owner).
- Privacy, secret and code scans and the no-deploy check: part of `npm run verify:local`.
