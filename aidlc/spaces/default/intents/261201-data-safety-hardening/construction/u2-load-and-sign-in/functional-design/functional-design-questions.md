# Functional Design Questions: U2 No re-load, restore and e-mail erasure

Sources: `unit-of-work.md` (U2, owns FR3, FR4, FR5), `unit-of-work-story-map.md` (FR3.1 to FR5.9), `requirements.md`, and the requirements review point R-09 (renamed families), which was accepted as open at requirements approval and is raised here.

Decided in design without a question (recorded in `functional-spec.md` with alternatives):

- The secret key for the family-name fingerprint is a local setting read by the load script and the app server, never stored in the database. The database keeps only a check value, so a missing or different key is detected (FR3.3, FR3.4).
- The load record of a family no longer holds a plain hash of the family name: its key becomes the keyed fingerprint.
- A restored parent invited at the old address gets the old sign-in account back with a new password; invited at a different address, the old account is erased once the new invitation is accepted.

## Q1. [Product owner] Which names a deleted family blocks

Today the app lets a super admin rename a family. If a family loaded from the spreadsheet is renamed and later deleted, a block on its current name would not match the unchanged spreadsheet row, and the load would create the family again (review point R-09). The design always blocks the name the family was loaded under. The question is whether its current name is blocked too.

A. Block both: the name it was loaded under and its current name. A family added by hand is blocked by its current name. Cost: an unrelated family that shares the current name is also blocked and must be added by hand.
B. Block only the name it was loaded under; a family added by hand is blocked by its current name.
X. Other (please specify)

[Answer]: A

## Q2. [Product owner] Whether anonymised families are blocked too

The requirement asks for the block on permanent deletion (FR3.4). An anonymised family stays in the app as "Anonimizált család", and the anonymise-or-delete run decides between the two only when it runs. Today an anonymised family's load record stops a re-load, but a family added by hand and then anonymised has no load record, so a later load could create it again.

A. Block on both outcomes: every anonymise-or-delete run saves the fingerprint, and the run needs the secret key whichever way it goes. The load reports the row as blocked by an earlier removal.
B. Block only on deletion, as the requirement says. An anonymised loaded family keeps its load record; an anonymised hand-added family is not blocked.
X. Other (please specify)

[Answer]: A

## Q3. [Product owner] Holding the address of a removed parent who never signed in

While a removed family can still be restored, its addresses may not be used for another parent (FR4.5). A parent who signed in has an account, and the design keeps that account's address until the family is anonymised or deleted (FR5.3). A parent who was invited but never signed in has only the address on their record, and removal already clears that today.

A. Hold only sign-in addresses. A never-signed-in parent's address stays cleared at removal; after a restore the super admin enters it again, and until then nothing reserves it.
B. Also keep the never-signed-in parent's address, hidden, until the family is restored, anonymised or deleted, so it is held too.
X. Other (please specify)

[Answer]: A

## Q4. [Developer] How sign-in addresses are erased from the sign-in service

The sign-in service keeps its own copy of each address (FR5.1). The database can already change that copy directly: the e-mail change confirmation does so today. The requirements also ask for a list of unfinished erasures with a retry button (FR5.6, FR5.7).

A. Through the sign-in service's admin interface, right after the database change is saved: the sign-in user is deleted there. A failure leaves the removal done, tells the super admin, and lists the erasure on the data protection page with a retry button. This is the supported way and keeps working on a hosted service.
B. Inside the same database change, by editing the sign-in service's tables directly, as the e-mail change confirmation does. It cannot half-fail, so the pending list stays empty in practice. It depends on direct writes that a hosted sign-in service may restrict.
X. Other (please specify)

[Answer]: A
