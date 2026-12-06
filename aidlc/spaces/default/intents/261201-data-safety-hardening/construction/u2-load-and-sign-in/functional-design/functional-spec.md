# Functional Specification: U2 No re-load, restore and e-mail erasure

## Scope and sources

U2 stops the spreadsheet load from creating a removed family again, lets a restored family's parents sign in again through a new invitation, and erases sign-in addresses when a family is anonymised or deleted, or a parent is removed alone.

- Unit: U2 `u2-load-and-sign-in` in `unit-of-work.md` (owns FR3, FR4, FR5; boundary: database, sign-in service calls, spreadsheet load, data protection admin page; notes: FR3 merged before any real data is loaded, R-09 raised with the owner, design settles the key and safe repeat).
- Requirement rows: FR3.1 to FR3.5, FR4.1 to FR4.5, FR5.1 to FR5.9 in `unit-of-work-story-map.md`; text in `requirements.md`, with NFR1 to NFR6 and the constraints.
- Owner answers Q1 to Q4 in `functional-design-questions.md`: block the loaded and the current name (Q1), block on anonymisation too (Q2), hold only sign-in addresses (Q3), erase through the sign-in service with a pending list (Q4).
- No stories (`stories.md`) and no component catalogue (`components.md`) exist: Domain Design did not apply. The code knowledge base and a read of the current code stand in for the component view.
- Entity shapes: `entities.md`. Decision rules: `rules.md`. Both are the source of truth; this file is the source of truth for the ordered behaviour and the state transitions below.

## What the code does today

- The load remembers a family by a source key that is a plain (unkeyed) hash of its spreadsheet name. Deleting a family deletes that record, so loading the same row again creates the family again (#5). Anyone with a list of names could also recompute the plain hash.
- Removal of a family deactivates each member's account, clears the parent's link to it and clears the address on the parent record. The account keeps its address and the sign-in service keeps its user, so the address stays taken for ever (#6). Nothing links the removed parent to the account any more.
- The anonymise-or-delete run deactivates accounts by following parent links, which removal has already cleared, so it finds none. Accounts and sign-in users keep their addresses after anonymisation or deletion; a test pins this as an exception (BR35.2).
- A parent removed alone keeps a deactivated account with its address, and their revoked invitations keep the address for 90 days until housekeeping deletes them.
- An archived family cannot be renamed (the directory save refuses it), so its name is fixed from removal to the run.

## Design decisions

### D1 Where the secret key lives (FR3.2, FR3.3, FR3.4)

**Decision.** The key is a local setting of the load script and the app server (BR1.2). The database stores only a check value, recorded by the first use and never changed (BR1.3). Every database call that saves or checks fingerprints carries the check value, so the database itself refuses a different key (BR1.4).

**How it stays stable between load runs.** The key is made once for each place the app runs (a command writes a random key into the local settings file when none is there) and kept in the owner's password manager. The hosting work copies the same key into the host's secret settings. Because the check value never changes, a run with any other key stops before writing (FR3.3); there is no key change procedure in this work.

**Alternatives rejected.**

- Keep the key inside the database, in a private settings table, and make fingerprints there. Rejected: the key would sit next to the fingerprints, so anyone who reads the database could test a list of names against them, which is what the keyed hash is meant to prevent; and FR3.3 assumes a key that a run can lack or get wrong.
- Send the key to the database as a call argument and hash there. Rejected: call arguments can reach database logs.

**Consequence.** A lost key means no anonymise-or-delete run and no load until a key change procedure exists. The owner keeps the key safe.

### D2 What a deleted family blocks (FR3.1, R-09, Q1, Q2)

**Decision.** Every anonymise-or-delete run blocks the fingerprint of the name the family was loaded under (taken from its load record) and the fingerprint of its current name, whichever outcome the run reaches (BR3.1). The load record is deleted on both outcomes (BR3.3). The family's load key becomes the keyed fingerprint itself (BR2.2), so the run never needs the spreadsheet name.

**Why.** The loaded name closes R-09: a renamed and later deleted family still blocks the unchanged spreadsheet row. The current name covers a family added by hand and one that may appear under its new name in a remade spreadsheet. Blocking on anonymisation as well closes the gap for a hand-added family that ends up anonymised, and removes the last plain-hash record of a name.

**Alternative rejected.** Keep the anonymised family's load record so a re-load replays it. Rejected by the owner (Q2): it leaves a hand-added anonymised family unblocked and keeps a second mechanism.

**Accepted limits.** Another family with a blocked name is blocked too and is added by hand; a spelling that survives the comparison form gets past the block (both accepted in `requirements.md`).

### D3 Keeping a removed member's account findable (FR5.3, FR4)

**Decision.** Family removal writes a RemovedMemberAccount (parent, account) for each active member with an account, before it clears the parent's link (BR4.1). The account stays deactivated with its address. The link goes when the parent accepts a new invitation (BR4.4, BR4.5) or when the family is anonymised or deleted (BR5.1).

**Alternatives rejected.**

- Keep the account link on the removed parent's record. Rejected: many reads and access checks treat a linked account as a working sign-in; a separate record touches none of them.
- Find the account by the address. Rejected: removal clears the address on the parent record, and an account address can change.

### D4 Restore through the old account (FR4.1, FR4.2)

**Decision.** After a restore the super admin enters the parent's old address and sends an invitation as for any parent; the address check lets that one address through for that one parent (BR4.3). On acceptance the old sign-in user is reused with the new password, unbanned, reactivated and linked (BR4.4). Invited at a different address, the parent gets a new sign-in user and the old account is erased (BR4.5).

**Why.** Reusing the account keeps the history that points to it, and the new password, set only through the new invitation, is what proves the sign-in comes back only that way. The sign-in service also refuses a second user with the same address, so creating a new one would fail.

**Alternative rejected.** Delete the old sign-in user at restore and create a new one at acceptance. Rejected: history would point to an account with no sign-in user, and a failed delete would block the invitation.

### D5 Erasing through the sign-in service (FR5.1, FR5.6, FR5.7, Q4)

**Decision.** The database change (the anonymise-or-delete run, a parent removed alone, an acceptance at a different address) sets the placeholder address on the account and adds a SignInErasure in the same transaction. After it commits, the app server deletes each listed sign-in user through the sign-in service's admin interface and marks the erasure done (BR5.3). Deleting the user also removes its sessions and its stored identity. A failure leaves the change done, is reported, and stays on the data protection page with a retry button (BR5.4, BR5.7).

**Alternative rejected.** Edit the sign-in service's tables inside the same transaction, as the e-mail change confirmation does. Rejected by the owner (Q4): it depends on direct writes a hosted sign-in service may restrict.

**Placeholder, not deletion, for the account.** The account row stays with the placeholder address (BR5.6), because grants, audit rows and other history refer to its id.

### D6 Who sees which refusal (FR4.5, FR5.8, NFR5)

**Decision.** The shared address check keeps answering every caller with the same refusal, so no one learns whose address it is. Two new specific answers go only to the super admin, who can see every family anyway: EMAIL_HELD_BY_REMOVED_FAMILY (BR4.3) and EMAIL_ERASURE_PENDING (BR5.5). A parent changing their own address, a coordinator, and the load see the existing EMAIL_UNAVAILABLE.

**Alternative rejected.** Show the specific reason to everyone. Rejected: it would tell a parent that an address belongs to a removed family (NFR5).

### D7 Never-signed-in parents (FR4.5, Q3)

**Decision.** Only sign-in addresses are held. A parent who never signed in has no account, removal clears their address on record as today, and after a restore the super admin enters it again. Their revoked invitations keep the address only until the anonymise-or-delete run deletes them or housekeeping does after 90 days, and they do not hold it (a revoked invitation is not counted by the address check).

## Workflows

### W1 Load run start (FR3.3)

1. The script reads and checks the workbook and the mapping file as today.
2. It reads the key from the local settings. Missing key: the run stops with `fingerprint_key_invalid`; nothing is written (BR1.4, BR2.1).
3. It sends the check value to the database's key check. The database stores it if none is stored, else compares. Different: the run stops with `fingerprint_key_invalid`; nothing is written.
4. The run goes on as today.

### W2 Loading one family row (FR3.1, FR3.5)

1. The script builds the source key 'u15:family:' plus the fingerprint of the spreadsheet name (BR2.2) and sends it with the check value and the family.
2. The database checks the caller (system only) and the input as today, then checks the check value (BR1.4).
3. It takes the per-key lock for the source key (BR2.5).
4. If the fingerprint is blocked for the community: answer refused, `family_blocked`; nothing is created (BR2.3).
5. Otherwise as today: replay a stored load record, or check addresses (now including BR4.3 and BR5.5, both answered as EMAIL_UNAVAILABLE to the load) and create the family and its load record.
6. The report lists a `family_blocked` row by its row number with the text that an earlier removal blocked it (BR2.4).

### W3 Family removal (FR5.3)

As today, with one step added in the directory step, before each parent's sign-in link is cut: write a RemovedMemberAccount for each active parent with an account (BR4.1). Account deactivation, session end, address clearing on the parent record and invitation revocation stay as they are.

### W4 Restore and new invitation (FR4.1 to FR4.5)

1. The super admin restores the family as today. Parents and children are active, without accounts; RemovedMemberAccount links stay (BR4.2).
2. The super admin enters a parent's address and sends an invitation. The address check (W8) lets the parent's own held address through; any other held address is refused.
3. The parent accepts:
   - **Same address as the held account:** reservation finds the held account's sign-in user through the RemovedMemberAccount link; acceptance first commits the database part (reactivate the account, link the parent, delete the link, raise the access version), then sets the new password and lifts the ban. A failed acceptance never deletes the reused sign-in user and leaves the ban in place; accepting again finishes the job (BR4.4).
   - **Different address:** a new sign-in user is created as today; the acceptance erases the old account (placeholder, SignInErasure with reason account_replaced) and deletes the link; after commit W6 runs for that erasure (BR4.5).
4. Before acceptance, no old sign-in, session or invitation works (BR4.2).

### W5 Anonymise-or-delete run (FR3.4, FR5.1)

1. The super admin confirms the run on the data protection page. The app server reads the key; missing: refused, nothing happens (BR3.2). It makes the check value and the fingerprint of the archived family's current name.
2. The database checks session, caller, family, version, blockers and confirmation as today, then the check value (BR1.4). Different: refused, nothing changes.
3. Locks as today (family row, duties and places, accounts, parents, memberships), with the accounts taken from the RemovedMemberAccount links instead of the cleared parent links. Then the per-key locks of the fingerprints to block, ascending (BR2.5).
4. Clean-up steps and grant endings as today.
5. Blocks the loaded-name fingerprint (if a load record exists) and the current-name fingerprint (BR3.1).
6. For each RemovedMemberAccount: placeholder address, still deactivated, SignInErasure with reason family_anonymised or family_deleted (decided in step 8, so the rows are written after it), link deleted (BR5.1).
7. Deletes invitations, e-mail change requests, profiles, memberships and standings as today.
8. Decides anonymise or delete as today; deletes the load record on both outcomes (BR3.3).
9. Returns the outcome and the list of erasures. After commit the app server runs W6.

### W6 Erasing from the sign-in service, and retry (FR5.6, FR5.7)

1. For each erasure in the list (after a commit) or the one retried (from the data protection page):
2. The app server asks the sign-in service to delete the user.
3. Deleted, or already gone: the database marks the erasure done, which deletes the SignInErasure; done twice answers done (BR5.3, BR5.4).
4. Unavailable or refused: the database records the try (attempts, time, failure kind); the SignInErasure stays.
5. The result message of the original action says it succeeded and, if any erasure failed, how many addresses are not erased yet and that they are on the data protection page. The retry answers erased or still pending.

### W7 Parent removed alone (FR5.2)

As today, plus, in the same change: placeholder address on the parent's account, SignInErasure with reason parent_removed, and every invitation of the parent deleted (BR5.2). No link is kept and no fingerprint is saved (BR3.4). After commit the app server runs W6.

### W8 The shared address check (FR4.3, FR4.5, FR5.4, FR5.8)

In order; the first match decides:

1. The address is the account address of a RemovedMemberAccount: available only when the target is that link's own parent and the family is active again; otherwise refused, EMAIL_HELD_BY_REMOVED_FAMILY for the super admin (BR4.3).
2. The address is the address of the sign-in user of a pending SignInErasure: refused, EMAIL_ERASURE_PENDING for the super admin (BR5.5).
3. Any other account, sign-in user, address on record or open invitation holds it: refused, EMAIL_UNAVAILABLE, as today.
4. Otherwise available (BR5.8).

Everyone other than the super admin gets EMAIL_UNAVAILABLE for steps 1 and 2 as well (D6).

## State transitions

### Account

| From | Event | To |
|---|---|---|
| active | family removal (link kept) or parent removed alone | deactivated |
| deactivated, link kept | new invitation accepted at the same address | active |
| deactivated, link kept | new invitation accepted at a different address; family anonymised or deleted | erased (placeholder, deactivated, terminal) |
| deactivated, removed alone | the removal itself | erased (terminal) |

### SignInErasure

| From | Event | To |
|---|---|---|
| (none) | an account is erased | pending, 0 tries |
| pending | the sign-in service fails | pending, tries + 1, last failure recorded |
| pending | the sign-in service deletes the user or says it is gone | done (row deleted) |

### RemovedMemberAccount

| From | Event | To |
|---|---|---|
| (none) | family removal | kept |
| kept | family restored | kept |
| kept | invitation accepted (either address); family anonymised or deleted | gone |

## Where addresses are stored (FR5.5)

| Store | Family anonymised or deleted | Parent removed alone | Why |
|---|---|---|---|
| Account address | placeholder (BR5.1) | placeholder (BR5.2) | The row stays for history that refers to its id. |
| Sign-in service user and its stored identity, with sessions | deleted through the sign-in service (W6) | same | |
| Sign-in service's own log rows that name the user | deleted by the erasure-done step, if they hold the address | same | Code generation first checks whether the local sign-in service writes the address there; if it does not, there is no step. |
| Address on the parent record | cleared at removal; record deleted by the run (today) | cleared at removal (today) | |
| Invitations | revoked at removal, deleted by the run (today) | deleted at removal (BR5.2) | |
| E-mail change requests | deleted at removal (today) | same | |
| Queued mail | holds no address; it is read at send time and the delivery is cancelled when the parent has no active account (today) | same | |
| Resend-limit rows | kept up to 24 hours, then housekeeping deletes them | same | A plain hash of the address, used only to limit resends; deleting it early would let an address be flooded. |
| Sign-in attempt rows | kept up to 30 minutes, then housekeeping deletes them | same | A plain hash of the address, used only for the sign-in lockout. |
| Family load record | deleted by the run (BR3.3) | kept with the family | The row hash covers the whole spreadsheet row and cannot reveal one address without every other value in it; it goes when the family is anonymised or deleted. |
| Audit and stored command results | hold ids, not addresses | same | Code generation confirms no address is written there. |
| Local mail catcher | not an app record | same | Development only; emptied by resetting the local stack. Hosted mail is the hosting work. |

## Entity relationships (derived from `entities.md`)

```mermaid
erDiagram
  Community ||--o{ BlockedFamilyName : "blocks"
  Family ||--o{ FamilyLoadRecord : "loaded as"
  Family ||--o{ RemovedMemberAccount : "removed members"
  Parent ||--o| RemovedMemberAccount : "kept link"
  Account ||--o| RemovedMemberAccount : "kept account"
  Account ||--o| SignInErasure : "pending erasure"
  Parent ||--o{ Invitation : "invited"
```

<!-- Text fallback: a community has many blocked family names; a family has load records and, while removed, kept links from its removed parents to their accounts; an account has at most one pending erasure; a parent has invitations. FingerprintKeyCheck stands alone, one per database copy. -->

## Rules summary (derived from `rules.md`)

- Key and fingerprint: BR1.1 to BR1.4.
- Load: BR2.1 to BR2.5.
- Blocking on anonymise or delete: BR3.1 to BR3.4.
- Restore and invitations: BR4.1 to BR4.6.
- Erasure: BR5.1 to BR5.9.

## Tests the design asks for (NFR1, NFR2)

Each new or changed database rule gets the fixed list. A case that cannot apply says why.

| Rule | Allowed | Refused | Out of reach | Outdated screen | Repeated click | Two at once |
|---|---|---|---|---|---|---|
| Load with block (BR2.3, BR2.5) | unblocked row loads | blocked row: `family_blocked`, nothing created | non-system caller refused (today) | not applicable: no screen | same key replays (today) | load and run on one fingerprint, each order forced by holding the per-key lock |
| Key check (BR1.3, BR1.4) | first value stored, same value passes | different value: `FINGERPRINT_KEY_MISMATCH`, nothing written | non-system or non-super-admin caller refused | not applicable | same value twice passes | two first uses with different values: one stored, the other refused |
| Run saves fingerprints and erases (BR3.1, BR5.1) | anonymise and delete each block both names and erase each kept account | missing or different key: refused, nothing changes | another community's family answers as missing (today) | stale version (today) | same request key replays (today) | run against load (above); run against acceptance of a held address after a second removal |
| Kept link at removal (BR4.1) | link written per member with an account | not applicable: removal refusals are unchanged | today's removal reach | today's version check | today's replay | removal against the member's own command (today's standing lock) |
| Address check (BR4.3, BR5.5) | own held address for the restored parent; erased address free | held address for another parent; pending address | coordinator and parent get EMAIL_UNAVAILABLE | not applicable | not applicable | invitation to a held address against the run that erases it |
| Acceptance reuse (BR4.4, BR4.5) | same address reuses account; different address erases old one | expired or revoked invitation (today) | not applicable: token-based | not applicable | same request key replays (today) | acceptance against a second removal of the family |
| Erasure done and retry (BR5.3, BR5.4) | done deletes the erasure | non-super-admin retry denied | another community's erasure answers as missing | not applicable | done twice answers done | two retries of one erasure |

End-to-end tests, against the local stack and its sign-in service:

- **R-09:** load, rename, remove, delete, load again: nothing is created and the row is reported blocked. The same with anonymisation, and with a hand-added family.
- **FR4:** load or add, invite, sign in, remove, restore, invite at the old address, accept: sign-in works with the new password only; the old password and old session do not.
- **FR5.9:** remove a family through the normal command, then run anonymise; separately delete; separately remove one parent. Afterwards no member's address is in any store marked erased above, including the sign-in service.
- **FR5.6 and FR5.7:** the sign-in service answers unavailable: the action is done, the message says so, the erasure is listed; retry with the service back: the list empties.

Tests that pin the replaced behaviour (BR35.2 and the address staying taken after removal) change in the same pull request (NFR6).

## Delivery order

The unit may be too large for one pull request; FR3 goes first and must be merged before any real data is loaded.

1. **FR3:** key setting and check, fingerprint function, load key change, block on both run outcomes, load report. The run's erasure part is not in this piece.
2. **FR5:** kept links, erasure in the run and at removal alone, sign-in service deletion, pending list and retry, address check steps.
3. **FR4:** address check for the restored parent, acceptance reuse and replacement, screen texts.

FR4 depends on the kept link from piece 2.

## Points for code generation

- Confirm whether the local sign-in service writes addresses into its own log rows (see "Where addresses are stored").
- Confirm that audit rows and stored command results hold no address.
- New database functions follow the use-case template (active session, shared idempotency entry before checking the caller, result envelope, refusals through `U3R00`), start with `revoke all` then `grant execute`, and stay schema-neutral; the identity catalogue and notification use-case tests are extended for the new functions and tables.
- Add the new test files to their `test:database:*` script and the shuffled run; add test addresses to the privacy allowlist.
- The Hungarian texts of BR2.4, BR3.2, BR4.3, BR4.6, BR5.3 and BR5.5 are written in code generation; the owner checks the changed screens by screenshot.

## Assumptions

- No real data exists yet, so no record made by today's behaviour needs moving: existing load records with plain-hash keys, and addresses kept by earlier removals, are cleared by resetting local data.
- The pending-list addition reuses the data protection page's existing styles (no Stitch design, as `requirements.md` states).
