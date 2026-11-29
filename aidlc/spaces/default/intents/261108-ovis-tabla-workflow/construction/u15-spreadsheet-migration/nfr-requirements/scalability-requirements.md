# Scalability Requirements: u15-spreadsheet-migration

Sources: `functional-spec.md` and `rules.md` of this Unit, `requirements.md`, `contract-summary.md` (C17) and `technology-stack.md`.

One community, loaded once by one person. There is no growth, scaling or concurrent-run requirement. The expected size is about 20 families; the upper limit is the one in `security-requirements.md` (NFR1.6). Records are loaded one at a time over one connection. Two runs at the same moment are not a supported way of working; the stored source keys still prevent duplicates (`reliability-requirements.md`, NFR5.2).
