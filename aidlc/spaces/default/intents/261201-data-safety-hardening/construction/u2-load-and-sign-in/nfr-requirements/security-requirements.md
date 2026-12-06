# Security Requirements: U2 Spreadsheet load and sign-in after removal

## Context

Sources: NFR5 in `requirements.md` (no change widens anyone's reach; refusals do not reveal whether a record exists), FR3 to FR5 and answers Q1 to Q4 of the functional design; the functional design (`functional-spec.md` D1 to D7, W1 to W8 and the address-store table; `rules.md` BR1.1 to BR5.9); the team code style (business rules in named database functions behind row-level security, `revoke all` then explicit `grant execute`) and the project rules (no real names or contact details in the repository; never hardcode secrets).

## Authorization model

- **Load:** only the system load role runs the load, as today. The blocked-name list is read only inside the load and run functions.
- **Anonymise-or-delete run, pending erasure list and retry:** super admin only (BR5.7).
- **Address check:** the specific refusals (`EMAIL_HELD_BY_REMOVED_FAMILY`, `EMAIL_ERASURE_PENDING`) go to the super admin only; everyone else gets `EMAIL_UNAVAILABLE` (D6).
- **Acceptance:** token-based as today; the reuse path applies only to the link's own parent (BR4.3, BR4.4).

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR5.1 | The secret key never leaves the local settings | `FAMILY_FINGERPRINT_KEY` is read by the load script and the app server only; never sent to the database, logged, shown in an error, written to a report or committed. Development and tests make their own invented key. The repository holds only the setting's name in the example settings file | Secret scan; a unit test that the load report and error messages contain no key; review of the example settings file |
| NFR5.2 | A fingerprint cannot be reversed without the key | HMAC-SHA256 with a key of at least 32 random bytes over the name in comparison form; the database stores only fingerprints and one check value (an HMAC of a fixed label), never the key or the name | Unit tests: same name and key give the same value; another key gives another value; a key under 32 bytes counts as missing |
| NFR5.3 | A wrong or missing key changes nothing | Missing key: refused before the database is called. Different key: the database refuses with `FINGERPRINT_KEY_MISMATCH` before any write, so no fingerprint made with a wrong key is stored | Refused cases of the key-check and run tests |
| NFR5.4 | Erased data is gone from every store | After a run or a removal alone, each store in the functional design's address-store table is erased or kept for its stated reason: placeholder address on the account, sign-in user and identity deleted through the sign-in service, invitations and change requests deleted. No address in audit rows or stored command results | FR5.9 end-to-end test; a check that audit and stored-result rows of these commands hold no address |
| NFR5.5 | Refusals reveal nothing to the wrong person | Only the super admin learns that an address is held by a removed family or waits for erasure; a coordinator or parent gets `EMAIL_UNAVAILABLE` for both; another community's family or erasure answers as missing | Out-of-reach cases of the address-check and erasure tests |
| NFR5.6 | A restored parent gets in only through a new invitation | Restore brings back no password, session or old invitation; old password and old session fail after a new acceptance | FR4 end-to-end test |
| NFR5.7 | The reused sign-in user is never left unprotected | The ban is lifted and the new password set only after the database commit; a failed acceptance leaves the ban and never deletes the reused user (BR4.4) | Acceptance test that fails after commit and before the ban is lifted, then accepts again |
| NFR5.8 | New database code keeps the permission pattern | New functions follow the use-case template, start with `revoke all`, grant execute only to the role that needs it, set a fixed search path; new tables have row-level security on and no direct read policy for application roles | `tests/database/identity-catalogue.test.ts` and `src/data/notification-use-cases.test.ts` extended in the same change; direct-read test per role for each new table |
| NFR5.9 | The sign-in service's admin key stays on the server | The deletion call uses the existing server-side admin client; the service key is never sent to a browser | Existing admin-client tests; review |

## Threat considerations

- **Re-loading a deleted family.** A family deleted on request must not come back from the spreadsheet under its old or new name (R-09). NFR5.2, NFR5.3 and BR3.1 cover both names.
- **Guessing names from fingerprints.** An unkeyed hash of a short name can be guessed by trying names; the key prevents that (NFR5.2).
- **Address probing.** Specific refusals would tell a coordinator whose address is held; NFR5.5 confines them.
- **Leftover sign-in.** A removed member's sign-in user would keep a working password; it is banned at removal and deleted at erasure (NFR5.4, NFR5.6).

## Data protection

The blocked-name list holds keyed fingerprints only. Test data is invented; any test e-mail address goes into `scripts/verification/privacy-allowlist.json`. The real workbook is never used by the automatic checks.
