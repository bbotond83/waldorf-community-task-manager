# Test Results (2026-12-06, U3 branch fix/u3-removal-results)

| Step | Command | Result |
|---|---|---|
| Build, start smoke, browser flow, accessibility, scan | npm run verify:local | LOCAL_VERIFICATION_PASS, 31 pass, 0 fail, 6 outstanding |
| Type check | npx tsc --noEmit | clean |
| Unit and integration | npx vitest run (92 files) | 1452 pass, 0 fail |
| Coverage | npx vitest run --coverage | lines 94.72%, branches 88.5%, functions 94.34% (floor 80) |
| Database, all files, worker_3 | npm run test:database:directory -- --test-name-pattern="in worker_3" | 3523 pass, 0 fail, 0 skipped |
| Moved clock | test:database:moved-clock 2027-02-15 (U3), 2027-03-06 (U1) | pass |
| Shuffled database | npm run test:database:shuffled | Not run (touches main data; needs owner approval) |

No failures, so no loop-back.
