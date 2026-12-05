# Functional Design Questions: U1 Removal races and lock order

## Why there are no questions

The requirements (FR1, FR2 in `requirements.md`) already state the outcome for every case, and the unit definition in `unit-of-work.md` says that design settles the lock approach. What is left is technical: which locks to take, in which order, and how to test the overlap. Those choices are recorded with their alternatives in `functional-spec.md` (section "Design decisions").

Choices that change what a person sees were checked against the requirements instead of asked again:

- A command that names a family or parent being removed at that moment waits until the removal ends (removals take under 2 seconds today) and then answers with the refusal it already gives for a removed family or parent. No new message text.
- Another family's clicks, and every read, take no new lock and never wait (NFR6 and the existing tests that pin this).

No `[Answer]:` is open.
