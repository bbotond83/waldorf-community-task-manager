# Technology Stack Decisions: u15-spreadsheet-migration

Sources: `functional-spec.md` and `rules.md` of this Unit, `requirements.md`, `contract-summary.md` (C17), `technology-stack.md` and the owner's answers Q1 and Q2.

| Need | Decision | Reason |
|---|---|---|
| Language and place | TypeScript under `scripts/`, run with Node 24 like the existing database tools | Same guard and connection; counted by the coverage requirement. It has its own error handling and does not reuse the tools' error printing (NFR1.1) |
| Database access | `pg` over one direct connection with `connectLocalStack` | BR180.3 |
| Database changes | New forward-only migrations | Team practice |
| Excel reader | SheetJS `xlsx` 0.20.3 from its maker's download address, development dependency | Owner answer Q2; official package under the name that advisories use (NFR7.1) |
| Mapping file | JSON, checked with the existing `zod` | No new library |
| Tests | Node's test runner for the script; real local database for the load functions | Existing practice |

`technology-stack.md` still lists the Excel reader as a production dependency. That is out of date: it was removed with the import screen, and this Unit adds a reader again, from a different source.

## Excel reader

Alternatives not chosen: the republished `@e965/xlsx` copy, which dependency scanning does not watch, even with an added check of our own; and writing a reader of our own (more code, higher risk of misreading the sheet). Q1's first choice of the republished copy rested on a wrong statement that scanning covered it, so Q2 replaces it.

| ID | Requirement | Pass criterion |
|---|---|---|
| NFR6.1 | A phone number is never loaded with a lost leading zero or plus sign. A text cell is read as written. A number-formatted cell is accepted only if the text the sheet shows for it starts with `0` or `+`; otherwise the family is refused with reason `phone_leading_digit_lost`, and the owner retypes the cell as text. | Invented cells: text; a number shown with a leading zero by its format; a number that has lost its zero (refused); a number in scientific notation (refused). |
| NFR6.2 | A date cell gives the same calendar day whatever the computer's time zone (BR180.9). | The date test passes in two time zones. |
| NFR6.3 | Hungarian accented text and line breaks inside a cell are read unchanged (BR180.18). | Invented cells with both. |
| NFR6.4 | Application code keeps at least 80% line, branch and function coverage, and every new or changed database function has the fixed test list; "outdated screen" is recorded as not applicable for service-only functions. New test files are added to the test scripts and the shuffled run. | `npm run verify:local` passes, and every listed test file exists. |

The code plan confirms that this download installs, passes the dependency scan and meets the audit proof in NFR7.1; if it does not, the choice comes back to the owner.
