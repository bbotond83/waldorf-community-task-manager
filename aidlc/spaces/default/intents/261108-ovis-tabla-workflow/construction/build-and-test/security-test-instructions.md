# Security Test Instructions

Security and privacy needs come from the Units' security requirements; their tests are listed in each `unit-test-instructions`, `code-generation-plan` and `code-summary`.

## Automated checks

```bash
npm run verify:security
```

It runs the privacy, secret, static-analysis (SAST) and no-deploy scans, then `npm audit --audit-level=high`. High and critical findings block.

## Access rules

Database tests act as real roles to check allowed, refused and out-of-reach cases; `identity-catalogue.test.ts` checks elevated functions and policies. They run in `npm run verify:local`.

## Local environment risk

The local stack publishes its ports on all network interfaces and uses publicly known default keys. Run it with `DB_ALLOW_ALL_INTERFACES=1` only with the owner's agreement, and stop it afterwards.
