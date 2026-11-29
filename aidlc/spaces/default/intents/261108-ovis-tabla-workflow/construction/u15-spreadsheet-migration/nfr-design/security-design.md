# Security Design: u15-spreadsheet-migration

Sources: `security-requirements.md`, `performance-requirements.md`, `scalability-requirements.md`, `reliability-requirements.md`, `observability-requirements.md`, `tech-stack-decisions.md`, `functional-spec.md` of this Unit and contract C17 in `contract-summary.md`. Component names are those in `logical-components.md`. Contains no names or contact details.

## Database access (NFR3.1 to NFR3.4)

- The Runner opens one connection through `connectLocalStack` with its default checks, then checks for exactly one community. No other code opens a connection (NFR3.2).
- The Loader calls only the five named functions, with bound parameters; it sends no other write and builds no query from a value (NFR1.7).
- New forward-only migrations replace or add the functions. Each changed or new function starts with `revoke all` and pins its search path. Only the five `migration_*` functions then grant `execute`, to the service role only. `library_owner_has_rights` stays granted to no role, as today (NFR3.1).
- The to-do and book loads share-lock the owner's family row, check that it is still active, then write, following the fixed lock order (NFR3.3).
- The account-less book owner is allowed inside the book load only. `library_owner_has_rights` also requires an account; the shared owner check of the signed-in commands is unchanged (NFR3.4).
- The loads never write a sharing choice (NFR2.1).

## Keeping values out of output (NFR1.1)

Two layers, so a missed case still prints nothing private:

1. **Closed report types.** The core returns problems made only of fixed tab names, fixed field names, row numbers, a labelled mapping file position, counts and reason codes from a fixed list. No free-text field exists. The Reporter is the only code that writes output, and it accepts only these types.
2. **A silent shell.** The command's entry file imports only built-in modules. It first replaces the console methods, turns off warning output and installs handlers for uncaught errors and unhandled rejections; only then does it load the rest dynamically. So an error while a module loads, a library warning and a background error all end in one fixed code, a non-zero exit and nothing else.

Adapters turn every library and database error into a fixed code at their boundary and drop the original message. The existing tools' error printing is not imported. Running out of memory can still escape both layers.

## Files (NFR1.2, NFR1.3, NFR1.6)

- The File gate never judges a path by comparing its text, because the owner's Mac treats capitals and lowercase in file names as the same, and the usual path resolution keeps the capitals as typed. It compares file identity (device and file number) instead. It finds the repository root from the script's own location, not from the folder the command is started in. It resolves the input through links, then walks up its parent folders: if any of them has the root's identity, the input is inside the repository.
- An input inside the repository is accepted only if its identity is that of one of the named fixture files. If identity cannot be read, the input is refused.
- Tests cover a repository path, a relative path, a link into the repository and a differently capitalised path. The capitals test runs where the file system ignores capitals and is reported as skipped elsewhere; a test of the identity walk with a faked file system runs everywhere, so the check machine covers the rule too.
- It checks the size from the file's details, then reads the file once into memory and checks the length again. All later steps use that copy.
- Nothing writes a file. The reader works from the memory copy.
- After parsing, the Layout check counts non-empty rows in the three tabs and stops above 2000, before the Loader is created.

## Reading untrusted content (NFR1.7, NFR1.8)

- The Workbook reader is the only part of a run that imports `xlsx`. It asks for the three tabs only and returns plain cells: kind, stored value, shown text and, for a date cell, its calendar day. It reads no formula text and evaluates nothing; a formula cell gives its stored result. The code plan confirms the library options that do this.
- The Mapping reader checks the fixed shape with `zod` and turns any failure into the table's fixed name and an entry position, discarding the validator's message and path. Every lookup table is a list, so a position is the entry's place in that list, from 1. A scan of the raw text finds a property written twice, which the standard JSON reader would drop; it and two entries that say the same thing in comparison form stop the run.

## Invented fixtures (NFR1.4, NFR1.5)

A delivery test owns the folder guard: the named file list, the comparison of the invented workbook with its readable text source, and the contact checks. A small fixture generator regenerates the workbook from that source. Hidden workbook content is covered by requiring the committed workbook to be byte for byte the one generated from the source. Numbers are recognised as NFR1.5 states: the parent tab's phone column by any non-empty value, elsewhere by 8 or more digits that are not a date. The e-mail and number checks read the workbook, the mapping file, the README and the whole text source. A digit run made only of zeros is a cell number format, not a number, and passes.

## Audit and dependency (NFR4.1, NFR7.1)

- The Runner has the Loader call `migration_record_run` once, after loading has started, with counts only.
- `xlsx` is installed from the maker's address as a development dependency. The pin test gains the exact address, and an import check allows the import only in these named files: the Workbook reader (`workbook-reader.ts`), the fixture generator (`build-fixture.ts`) and the test workbook helper (`test-workbook.ts`, which also builds the generated workbook of the timed run), all in `scripts/spreadsheet-load/`, plus the folder guard test. Nothing under `app/` or `src/` can use it. The audit coverage proof is the first build step; if it fails, work on the reader stops and the choice returns to the owner.
