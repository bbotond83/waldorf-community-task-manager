# Security Design: U2 Spreadsheet load and sign-in after removal

## Context

Implements NFR5.1 to NFR5.10 (`security-requirements.md`, `observability-requirements.md`) on top of the functional design (`functional-spec.md` D1 to D7, W1 to W8; `rules.md` BR1.1 to BR5.9). Settles the NFR requirements review's points R-04 (key format), R-05 (lost or different key) and, with `observability-design.md`, R-06 (log contents).

## S1 Key format and one shared fingerprint function (NFR5.1, NFR5.2; review R-04)

`FAMILY_FINGERPRINT_KEY` holds exactly 64 hexadecimal characters, which is 32 random bytes. One TypeScript module reads and checks it and makes fingerprints; the load script and the app server both import it, so the two can never differ in format or comparison form.

- **Check.** The value, trimmed, must match `^[0-9a-fA-F]{64}$`. Anything else (missing, shorter, longer, other characters, base64) counts as a missing key and answers `FINGERPRINT_KEY_MISSING` before any database call (BR1.4). The error text names the setting, never its value.
- **Bytes.** The key bytes are the decoded hex, so upper and lower case give the same key.
- **Fingerprint.** HMAC-SHA256 with the key bytes over the name in comparison form (BR1.1), written as lower-case hex.
- **Check value.** HMAC-SHA256 with the key bytes over the fixed label `family-fingerprint-key-check:v1` (BR1.3).
- **One comparison form.** The comparison form and single-line rules move from `scripts/spreadsheet-load/tidy.ts` into this module under `src/`, and `tidy.ts` re-exports them, so the load's existing behaviour and the fingerprint use one definition.
- **Create command.** Writes `randomBytes(32)` as hex into the local settings file only when no key is there; it never prints the key. `.env.example` gets the setting's name and a comment, no value.

```ts
// interface only
export type FingerprintKey = { readonly bytes: Buffer }; // never logged, never serialised
export function readFingerprintKey(env: NodeJS.ProcessEnv):
  { ok: true; key: FingerprintKey } | { ok: false; code: "FINGERPRINT_KEY_MISSING" };
export function familyFingerprint(key: FingerprintKey, name: string): string; // hex
export function keyCheckValue(key: FingerprintKey): string;                  // hex
```

Unit tests next to the module: same name and key give the same value; another key another value; upper-case hex equals lower-case; missing, 63 characters, 65 characters, a non-hex character and a base64 value each answer `FINGERPRINT_KEY_MISSING`; the error text never contains the value. A test of the load report and of the run's error messages asserts that the key does not appear.

## S2 Key check in the database (NFR5.3; review R-05)

A one-row table `fingerprint_key_check` (row-level security on, no policy, no grant to application roles) holds the check value. A shared internal step, called first inside the load key check, `migration_load_family` and the anonymise-or-delete run:

1. Lock the one row (`for update`); with no row, take a transaction lock on a fixed key and look again, so two first uses take turns.
2. No stored value: store this one. Stored and equal: go on. Different: refuse `FINGERPRINT_KEY_MISMATCH` before any write.

A different key is always a refusal, never "no blocks": the block lookup is reached only after this step passes, so a wrong key can neither load a blocked family nor store a fingerprint made with it. The forced two-at-once test (two first uses with different values) covers the race.

## S3 Lost key and replace command (NFR5.3, BR1.2; review R-05)

- The owner keeps a copy of the key in the password manager (functional design D1; BR1.2). The create command's message says so.
- The replace command overwrites the stored check value. While any blocked fingerprint exists it refuses unless started with an explicit confirmation flag, and its message says that every earlier block stops matching. It runs as the system role from the owner's computer only; no screen offers it.

## S4 Authorization and refusals (NFR5.5, NFR5.8)

| Function or action | Who may call | Refusal for others |
|---|---|---|
| Load key check, `migration_load_family` | system load role | as today |
| Anonymise-or-delete run | super admin of the community | as today |
| Pending erasure list, retry start (returns the one erasure to delete) | super admin of the community | denied; another community's erasure answers as missing |
| Mark done, record failure | the server's admin access only (added to `ADMIN_FUNCTIONS`), called right after the server's own delete call | not granted to any session role |
| Replace command | system role | not granted |

Mark done and record failure are not session functions on purpose: the acceptance at a different address (BR4.5) runs before any session exists, and a session that could mark an erasure done without a delete would free an address whose sign-in user still exists. The server calls them only with the answer of its own `deleteUser` call.

- New functions follow the use-case template (active session, shared idempotency entry before checking the caller, result envelope, refusals through `U3R00`), start with `revoke all` and grant execute only to the role named above, with a fixed `search_path`.
- New tables (`blocked_family_names`, `sign_in_erasures`, `removed_member_accounts`, `fingerprint_key_check`) have row-level security on and no read policy for application roles. A direct-read test per role per table expects no row or a permission refusal.
- `tests/database/identity-catalogue.test.ts` (elevated-function list, policy-test list, scope-probe decisions) and `src/data/notification-use-cases.test.ts` are extended for the new functions and tables in the same change.
- The shared address check returns `EMAIL_HELD_BY_REMOVED_FAMILY` and `EMAIL_ERASURE_PENDING` only when the caller is the super admin; every other caller, including the load, gets `EMAIL_UNAVAILABLE` (D6). Out-of-reach tests cover a coordinator and a parent.

## S5 Sign-in user handling (NFR5.6, NFR5.7, NFR5.9)

- **Reuse at acceptance (BR4.4).** Order: database part commits (account active, parent linked, link deleted, access version raised), then `setPassword`, then `setBan(false)`. A failure after commit leaves the ban; the reused user is never deleted on this path (the existing compensation that deletes a new user runs only for a user this acceptance created). Accepting again finishes the same steps.
- **Restore (NFR5.6).** Restore brings back no password, session or invitation; the old password and session are tested to fail after the new acceptance.
- **Deletion** uses the existing server-side `AdminAccess.deleteUser`; the service key stays in `admin-runtime.ts`, and the existing bundle test proves it never reaches browser output.

## S6 Erased data and placeholder (NFR5.4)

Each store in the functional design's address-store table is erased or kept for its stated reason. The placeholder address is built from the account id only (BR5.6), never from the old address. Code generation checks whether the local sign-in service writes the address into its own log rows and, only if it does, adds the deletion to the mark-done step.

## Alternatives rejected

- Key as free text of any length: two places could read it differently (review R-04).
- Key or hashing inside the database: functional design D1.
- Holding a database lock while the sign-in service is called: breaks NFR6.4 (see `reliability-design.md`, R1).
