# Security Test Instructions: Fresh QA stack seed

**Collaborator:** aidlc-quality-agent

## Privacy (NFR3)

`npm run verify:local` runs the privacy scan. Expected: `PRIVACY_SCAN_PASS`. The new tests use only invented addresses at `example.test`, already allowed by the scan.

## Injection and access

- The seed check builds SQL with a schema name from the QA configuration (`worker_1`), never from input; the parent's e-mail address goes in as a bound parameter.
- The QA stack stays on loopback only; `qa:prepare` and `qa:start` verify this and are unchanged.

## Dependencies

`verify:local` runs the dependency scan; high and critical findings block. No dependency was added or changed.

## Not covered

No SAST beyond what CI already runs on the pull request; this change adds no product code.
