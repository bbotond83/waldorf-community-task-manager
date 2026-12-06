# Business Rules: U2 No re-load, restore and e-mail erasure

## Rules

Sources: FR3, FR4 and FR5 of `requirements.md` with NFR1 to NFR6 and the constraints; the U2 boundary and notes in `unit-of-work.md`; the U2 rows of `unit-of-work-story-map.md`; answers Q1 to Q4 in `functional-design-questions.md`; team and project memory (use-case template, shared idempotency entry, lock order, no real data in the repository). No `components.md` exists for this work. Entity shapes are in `entities.md`.

```yaml
rules:
  # BR1 - The keyed fingerprint and its secret key
  - id: BR1.1
    statement: >
      A family-name fingerprint is a keyed hash (HMAC with SHA-256) made with the secret key over the name in the
      load's comparison form: Unicode NFC, every run of white space as one space, trimmed, lower case, accents kept.
    category: calculation
    applies_to: [load script, app server]
    trigger: a fingerprint is needed (load row, anonymise-or-delete run)
    logic: >
      IF a fingerprint is made THEN the load script and the app server use one shared function, so the same name
      gives the same fingerprint in both.
    violation: not applicable
    source: [FR3.2]

  - id: BR1.2
    statement: >
      The secret key is a local setting of the load script and the app server. It is never sent to the database,
      logged, shown, or written to the repository.
    category: policy
    applies_to: [load script, app server, local settings]
    trigger: start of the load script; each anonymise-or-delete run
    logic: >
      IF the setting is absent or shorter than 32 random bytes THEN the key counts as missing.
      Development and tests make their own invented key.
      The owner creates the key once with a provided command that writes 32 random bytes into the local settings
      file and records the check value (BR1.3); the owner keeps a private copy outside the repository.
      IF the key is lost THEN the owner may record a new key only through an explicit replace command; fingerprints
      blocked under the old key stop matching, so the replace command warns that every earlier block is lost and is
      refused while any blocked fingerprint exists unless the owner confirms.
    violation: treated as a missing key (BR1.4)
    source: [FR3.2, FR3.3, FR3.4, NFR5]

  - id: BR1.3
    statement: >
      The database keeps one check value per database copy: the keyed hash of a fixed label made with the key. The
      first load run or anonymise-or-delete run records it; it never changes afterwards.
    category: constraint
    applies_to: [FingerprintKeyCheck]
    trigger: a database call that saves or checks fingerprints
    logic: >
      IF no check value is stored THEN store the one given and go on. IF one is stored THEN it must equal the one
      given.
    violation: refused with FINGERPRINT_KEY_MISMATCH, nothing changes
    source: [FR3.3, FR3.4]

  - id: BR1.4
    statement: Every database call that saves or checks fingerprints carries the check value; a missing or different key changes nothing.
    category: validation
    applies_to: [migration_load_family, the anonymise-or-delete run, the load key check]
    trigger: the call starts, before any write
    logic: >
      IF the key is missing (BR1.2) THEN the app or script does not call the database and reports
      FINGERPRINT_KEY_MISSING. IF the check value differs from the stored one THEN the database refuses with
      FINGERPRINT_KEY_MISMATCH before writing anything.
    violation: "run stops (load) or the anonymise-or-delete run is refused with a clear message (FR3.4)"
    source: [FR3.3, FR3.4]

  # BR2 - The spreadsheet load
  - id: BR2.1
    statement: The load checks the key with the database before it writes anything.
    category: validation
    applies_to: [load script]
    trigger: after the files are read and checked, before the first family is sent
    logic: >
      IF the key is missing or the database answers FINGERPRINT_KEY_MISMATCH THEN the run stops with the run failure
      fingerprint_key_invalid and writes nothing, not even the run record.
    violation: run stops
    source: [FR3.3]

  - id: BR2.2
    statement: A family's load key is 'u15:family:' followed by the fingerprint of its spreadsheet name.
    category: calculation
    applies_to: [load script, FamilyLoadRecord]
    trigger: a family row is prepared
    logic: >
      IF a family row is sent THEN its source key is built from BR1.1 instead of a plain hash, so the load record
      never holds an unkeyed hash of a name. To-do and book keys stay as they are.
    violation: not applicable
    source: [FR3.2]

  - id: BR2.3
    statement: A family row whose fingerprint is blocked creates nothing.
    category: constraint
    applies_to: [migration_load_family]
    trigger: after the key check and the per-key lock, before the load record is looked up
    logic: >
      IF the community has a BlockedFamilyName with the row's fingerprint THEN answer refused with code
      family_blocked and create no family, parent, child, invitation or load record.
    violation: "refused: family_blocked"
    source: [FR3.1]

  - id: BR2.4
    statement: The run result names each blocked row by its spreadsheet row number and says an earlier removal blocked it.
    category: policy
    applies_to: [load report]
    trigger: migration_load_family answers family_blocked
    logic: >
      IF a row is blocked THEN the report lists it under the new row reason family_blocked with its row number and the
      Hungarian text that an earlier removal blocked it and that the family can be added by hand. To-dos and books
      whose owner is a blocked family are refused with their existing owner reason.
    violation: not applicable
    source: [FR3.1, FR3.5]

  - id: BR2.5
    statement: The load takes the same per-key lock that an anonymise-or-delete run takes for each fingerprint it blocks.
    category: constraint
    applies_to: [migration_load_family, the anonymise-or-delete run]
    trigger: a family row is loaded, or a fingerprint is blocked
    logic: >
      IF a load and a run meet on one fingerprint THEN whichever takes the lock first finishes first: a run first means
      the load is refused (BR2.3); a load first means its family exists before the block and is not touched.
      Lock order: the run takes the fingerprint locks right after the family row and before any task or assignment
      row, in ascending fingerprint order. The load takes its one fingerprint lock before it creates any row and
      waits on no existing family row while holding it, so the two cannot wait on each other.
    violation: not applicable; waited for
    source: [FR3.1]

  # BR3 - Saving fingerprints when a family is anonymised or deleted
  - id: BR3.1
    statement: >
      Every anonymise-or-delete run blocks the name the family was loaded under (from its load record, if any) and its
      current name, whichever outcome the run reaches (Q1, Q2).
    category: policy
    applies_to: [the anonymise-or-delete run]
    trigger: the run passes its checks and locks, before the outcome is decided
    logic: >
      IF the family has a load record THEN block the fingerprint in its source key. Always block the fingerprint of
      the current family name, made by the app server from the name of the archived family (an archived family cannot
      be renamed, so the name is fixed). Duplicates add nothing. The database cannot check the supplied fingerprint
      against the name, so a test pins that saving an archived family under a new name is refused.
    violation: not applicable
    source: [FR3.1, FR3.4]

  - id: BR3.2
    statement: Without a usable key the anonymise-or-delete run is refused and nothing changes.
    category: validation
    applies_to: [the anonymise-or-delete run, data protection page]
    trigger: the super admin runs it
    logic: >
      IF the key is missing or different (BR1.4) THEN refuse before any step runs, and show that the secret key is
      missing or does not match, so nothing happened.
    violation: refused, nothing changes
    source: [FR3.4]

  - id: BR3.3
    statement: The family's load record is deleted on both outcomes, after its fingerprint is blocked.
    category: policy
    applies_to: [the anonymise-or-delete run, FamilyLoadRecord]
    trigger: the run reaches its outcome
    logic: >
      IF the family is anonymised or deleted THEN delete its load record; only the BlockedFamilyName remains of the row.
    violation: not applicable
    source: [FR3.2, FR5.5]

  - id: BR3.4
    statement: A parent removed alone blocks nothing, because the family stays.
    category: policy
    applies_to: [parent removal]
    trigger: a parent is removed alone
    logic: IF only a parent is removed THEN save no fingerprint and leave the load record as it is.
    violation: not applicable
    source: [FR3.4]

  # BR4 - Restore and new invitations
  - id: BR4.1
    statement: Family removal keeps, for each active member with an account, the link to that account before the parent's own link is cleared.
    category: policy
    applies_to: [family removal, RemovedMemberAccount]
    trigger: family removal, in its directory step, before the sign-in link is cut
    logic: >
      IF a family is removed THEN write a RemovedMemberAccount for each active parent with an account. The account
      stays deactivated with its address; sessions end as today.
    violation: not applicable
    source: [FR5.3]

  - id: BR4.2
    statement: Restore brings no sign-in back by itself.
    category: policy
    applies_to: [family restore]
    trigger: a removed family is restored
    logic: >
      IF a family is restored THEN parents and children become active as today, without accounts, and every
      RemovedMemberAccount stays. Old sessions and invitations stay invalid.
    violation: not applicable
    source: [FR4.2]

  - id: BR4.3
    statement: >
      An address held by a removed, restorable family (the address of a RemovedMemberAccount's account) may be used
      only for a new invitation to that same parent once the family is restored.
    category: validation
    applies_to: [the shared address check, invitations, directory saves, e-mail change requests, migration_load_family]
    trigger: an address is entered or loaded
    logic: >
      IF the address belongs to a RemovedMemberAccount's account AND the target is that link's own parent, active
      after restore THEN it is available. IF it belongs to it AND the target is anyone or anything else THEN refuse.
      The super admin sees EMAIL_HELD_BY_REMOVED_FAMILY (restore the family, or anonymise or delete it first);
      everyone else, and the load, see the existing EMAIL_UNAVAILABLE. An address of any other active person is
      refused as today.
    violation: "refused: EMAIL_HELD_BY_REMOVED_FAMILY (super admin) or EMAIL_UNAVAILABLE"
    source: [FR4.1, FR4.3, FR4.5, NFR5]

  - id: BR4.4
    statement: >
      Accepting a new invitation at the old address gives the parent their old sign-in account back with the new
      password.
    category: policy
    applies_to: [invitation reservation, invitation acceptance]
    trigger: the parent accepts an invitation and their RemovedMemberAccount's account has the invited address
    logic: >
      IF so THEN the sign-in user of that account is reused: the new password replaces the old one, the ban is lifted,
      the account becomes active, the parent is linked to it, the RemovedMemberAccount is deleted and the account's
      access version is raised. Today's "an account already exists" refusal does not apply to this one account.
      Reservation finds the reuse target through the RemovedMemberAccount link, not through today's search for a
      sign-in user without an account. The database commit happens first; the ban is lifted and the password set
      only after it. IF acceptance fails at any point THEN the reused sign-in user is never deleted (today's cleanup
      of an unused new sign-in user does not apply to it), the ban stays, and the parent can accept again.
      Tests cover a failure after the database commit and before the ban is lifted, and a repeated acceptance.
    violation: not applicable
    source: [FR4.1, FR4.2]

  - id: BR4.5
    statement: Accepting a new invitation at a different address erases the old account.
    category: policy
    applies_to: [invitation acceptance]
    trigger: the parent accepts an invitation and their RemovedMemberAccount's account has another address
    logic: >
      IF so THEN a new sign-in user is created as today, and in the same acceptance the old account is erased (BR5.1
      steps with reason account_replaced) and the RemovedMemberAccount is deleted.
    violation: not applicable
    source: [FR4.1, FR5.1]

  - id: BR4.6
    statement: Screen texts about removal and restore say that sign-in comes back only through a new invitation.
    category: policy
    applies_to: [family removal confirmation, restore result, parent invitation form]
    trigger: the screen is shown
    logic: >
      IF a removal or restore text is shown THEN it says: removed members' sign-in ends; after a restore the super
      admin invites each parent again at their address, and the old sign-in does not come back without that.
    violation: not applicable
    source: [FR4.4]

  # BR5 - Erasing sign-in addresses
  - id: BR5.1
    statement: >
      When a family is anonymised or deleted, each of its RemovedMemberAccount accounts is erased in the same database
      change: placeholder address, deactivated, one SignInErasure, link deleted.
    category: policy
    applies_to: [the anonymise-or-delete run, Account, SignInErasure, RemovedMemberAccount]
    trigger: the run reaches its outcome
    logic: >
      IF the family is anonymised or deleted THEN for each RemovedMemberAccount: set the account address to the
      placeholder (BR5.6), keep it deactivated, add a SignInErasure with reason family_anonymised or family_deleted,
      and delete the link. This replaces today's deactivation loop over parent links, which finds nothing after a
      removal.
    violation: not applicable
    source: [FR5.1, FR5.3]

  - id: BR5.2
    statement: A parent removed alone has their address erased at that moment.
    category: policy
    applies_to: [parent removal, Account, SignInErasure, Invitation]
    trigger: a parent is removed alone
    logic: >
      IF a parent with an account is removed alone THEN set the account address to the placeholder and add a
      SignInErasure with reason parent_removed, in the removal's own change. Every invitation of that parent is deleted,
      not only revoked. No RemovedMemberAccount is written.
    violation: not applicable
    source: [FR5.2]

  - id: BR5.3
    statement: >
      After the database change is saved, the app server deletes each listed sign-in user through the sign-in service.
      A failure leaves the removal, anonymisation or deletion done and tells the super admin (Q4).
    category: policy
    applies_to: [app server, sign-in service, SignInErasure]
    trigger: the change commits and returns its list of erasures
    logic: >
      IF the sign-in service deletes the user, or answers that it is already gone THEN mark the erasure done (the
      SignInErasure is deleted). IF it is unavailable or refuses THEN record the try (attempts, time, failure kind),
      keep the SignInErasure, and the result message says how many addresses are not erased yet and that they are on
      the data protection page.
    violation: not applicable; the failure is reported, not refused
    source: [FR5.1, FR5.6, FR5.7]

  - id: BR5.4
    statement: Retrying an erasure is safe to repeat.
    category: policy
    applies_to: [data protection page, SignInErasure]
    trigger: the super admin presses retry, or two retries overlap
    logic: >
      IF retry is pressed THEN do BR5.3 for that erasure. A user already gone counts as done; marking done an erasure
      that no longer exists answers done again; a retry that overlaps another waits for it and then finds it done.
    violation: not applicable
    source: [FR5.7]

  - id: BR5.5
    statement: While an erasure is pending, its address cannot be used.
    category: validation
    applies_to: [the shared address check]
    trigger: an address is entered or loaded
    logic: >
      IF the address belongs to the sign-in user of a pending SignInErasure THEN refuse. The super admin sees
      EMAIL_ERASURE_PENDING (the deletion is still pending; retry it on the data protection page); everyone else, and
      the load, see EMAIL_UNAVAILABLE.
    violation: "refused: EMAIL_ERASURE_PENDING (super admin) or EMAIL_UNAVAILABLE"
    source: [FR5.8, NFR5]

  - id: BR5.6
    statement: The placeholder address is 'erased-' followed by the account id, at the domain 'erased.invalid'.
    category: constraint
    applies_to: [Account]
    trigger: an account is erased
    logic: >
      IF an account is erased THEN its address becomes the placeholder: unique, unable to receive mail (the .invalid
      domain is reserved), and naming no one. The account row stays for history.
    violation: not applicable
    source: [FR5.1]

  - id: BR5.7
    statement: Only the super admin of the community sees the pending list and may retry.
    category: authorization
    applies_to: [data protection page, retry action, the pending-list read]
    trigger: the page is read or retry is pressed
    logic: >
      IF the caller is not the community's super admin THEN refuse as today for that page. The list shows, per erasure,
      the reason, the date, the number of tries and the last failure kind, and no address, name or family.
    violation: denied, as for the rest of the page
    source: [FR5.7, NFR5]

  - id: BR5.8
    statement: An erased address is free for a new invitation.
    category: policy
    applies_to: [the shared address check]
    trigger: an address is entered after its erasure is done
    logic: >
      IF the erasure is done THEN no account, sign-in user, profile, open invitation or pending erasure holds the
      address, so the address check passes.
    violation: not applicable
    source: [FR5.4]

  - id: BR5.9
    statement: Every place that stores an address is either erased by these steps or kept for a stated reason.
    category: policy
    applies_to: [all stores listed in functional-spec.md, section "Where addresses are stored"]
    trigger: design review and the FR5.9 test
    logic: >
      IF a store is marked erased THEN the FR5.9 test proves no member's address is left there after the real
      sequence, including the sign-in service. IF a store is marked kept THEN its reason is stated.
    violation: test fails
    source: [FR5.5, FR5.9]
```

## Rules summary

| ID | Rule | Category | Source |
|---|---|---|---|
| BR1.1 | Fingerprint = keyed hash of the name in comparison form, one shared function | calculation | FR3.2 |
| BR1.2 | Secret key is a local setting; never in the database, logs or repository | policy | FR3.2, FR3.3, FR3.4 |
| BR1.3 | One check value per database copy, recorded once | constraint | FR3.3, FR3.4 |
| BR1.4 | Missing or different key changes nothing | validation | FR3.3, FR3.4 |
| BR2.1 | Load checks the key before writing anything | validation | FR3.3 |
| BR2.2 | Family load key is built from the fingerprint | calculation | FR3.2 |
| BR2.3 | Blocked fingerprint creates nothing | constraint | FR3.1 |
| BR2.4 | Report names blocked rows by row number | policy | FR3.1, FR3.5 |
| BR2.5 | Load and run share the per-key lock | constraint | FR3.1 |
| BR3.1 | Every anonymise-or-delete run blocks loaded and current name | policy | FR3.1, FR3.4 |
| BR3.2 | No usable key, no run | validation | FR3.4 |
| BR3.3 | Load record deleted on both outcomes | policy | FR3.2, FR5.5 |
| BR3.4 | Parent removed alone blocks nothing | policy | FR3.4 |
| BR4.1 | Family removal keeps each member's account link | policy | FR5.3 |
| BR4.2 | Restore brings no sign-in back by itself | policy | FR4.2 |
| BR4.3 | Held address only for that parent's new invitation | validation | FR4.1, FR4.3, FR4.5 |
| BR4.4 | Accepting at the old address reuses the old account | policy | FR4.1, FR4.2 |
| BR4.5 | Accepting at a different address erases the old account | policy | FR4.1, FR5.1 |
| BR4.6 | Removal and restore texts describe re-invitation | policy | FR4.4 |
| BR5.1 | Anonymise or delete erases each kept account | policy | FR5.1, FR5.3 |
| BR5.2 | Parent removed alone erased at once | policy | FR5.2 |
| BR5.3 | Server deletes the sign-in user after commit; failure is reported | policy | FR5.1, FR5.6, FR5.7 |
| BR5.4 | Retry is safe to repeat | policy | FR5.7 |
| BR5.5 | Pending erasure holds its address | validation | FR5.8 |
| BR5.6 | Placeholder address names no one | constraint | FR5.1 |
| BR5.7 | Only the super admin sees and retries | authorization | FR5.7 |
| BR5.8 | Erased address is free again | policy | FR5.4 |
| BR5.9 | Every address store is erased or kept for a reason | policy | FR5.5, FR5.9 |
