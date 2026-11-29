# Observability Design: u15-spreadsheet-migration

Sources: `observability-requirements.md`, `security-requirements.md`, `tech-stack-decisions.md` and `functional-spec.md`.

| ID | Design |
|---|---|
| NFR4.2 | The Runner collects one report value: four counts for each of families, to-do tasks and books, a list of problems (tab, row numbers or labelled mapping file position, field name, reason code), the count and row numbers of book owners kept as typed text (BR180.11), and run-level results from a fixed list: a failure code and whether the run record was written, was not written or was not due. When anything throws while a family, task or book record is being sent or its answer is being read (an unexpected answer state included), the Runner adds the failed load rows: the tab code and row numbers of that record, taken from the planned record, never from the error. When a book owner's parent lookup or the reading of its answer throws, they are the books tab and the rows of every planned book that uses that owner cell. The failed load rows are a separate optional value holding only a tab code and row numbers, absent for every other stop, the run record included. They are not a refusal and change no count; the Reporter prints them with fixed wording next to the run failure line. The Reporter prints it in a stable order, grouped by tab and then row, on success and on a stopped run. Typed-text owners are information, not problems. |
| NFR4.3 | One pure function derives the exit code from the report and the run-record result: zero only with no refusal, no failure and a written record. Typed-text owners do not change it. |

The same counts, in the fixed text form of BR180.15, go to the audit record. No metrics, traces, alerts or log file.
