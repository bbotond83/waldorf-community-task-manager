# Reverse Engineering Timestamp

## Run Record

- Date: 2026-12-09
- Commit: 7646f3263ac64a6dec21ff3ac0059b6db4c5d913
- Repository: waldorf-community-task-manager
- Intent: 261209-app-side-lockout
- Run type: full rescan (scope security-patch, Minimal depth). All nine artifacts replaced; content outside the identity area is carried from the earlier store (full rescan at fee83a1, focused scan at f46ab04) and re-checked only by counts, file lists and targeted search.
- Method: reading and text search only. No tests, builds or programs were run.
- Deep: src/identity/ (sign-in, service, reset, account changes, admin client, crypto, events, cookies, session), the `[auth]` part of supabase/config.toml, migrations M014 (sign_in_attempts), M016, M019 (privilege part), M020, the hook and lockout tests, app/bejelentkezes/actions.ts, proxy.ts, the QA seed and delivery helpers, app/teacher/_lib/paging.ts, package.json, vitest.config.ts, ci.yml head.
- Skimmed: the rest of app/, src/application, src/data, src/access, src/runtime, scripts/, the other 76 migrations, tests/.
- Left out: AI-DLC's install (.claude/, .codex/, .agents/, .aidlc/, aidlc/), node_modules, .next, coverage, test-results, qa-results, _bmad, _bmad-output, source-materials, gitignored files (.env files not opened).
- Not measured: test results, coverage, vulnerability audit.

## Scope of Analysis

```yaml
scope_version: 1
kind: full
intent: 261209-app-side-lockout
fingerprint: 4e842d455f539dd183cfa00170ec1f91e6bc9f99
analyzed:
  paths:
    - ./
  components:
    - Web Delivery
    - Application Facades
    - Data Ports
    - Access Policy
    - Identity
    - Runtime Composition
    - Notice Delivery and Timed Run
    - Teacher Schedule
    - Database Domain Functions
    - Sign-in Lockout Database Objects
    - Database Tooling
    - Spreadsheet Load Script
    - Verification Pipeline
    - QA Retest Harness
    - Test Suites
shallow:
  paths:
    - src/application/
    - src/data/
    - src/access/
    - src/runtime/
    - scripts/spreadsheet-load/
    - scripts/db/
    - supabase/migrations/
    - tests/browser/
    - tests/integration/
