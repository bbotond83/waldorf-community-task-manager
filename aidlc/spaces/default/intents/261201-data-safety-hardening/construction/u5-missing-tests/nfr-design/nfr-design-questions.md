# NFR Design Questions: U5 Missing two-at-once and clock-change tests

No questions for the owner. The NFR requirements set measurable targets, the owner settled the visible choices in Functional Design (Q1 to Q3, with the Q3 correction), and U5 adds tests only. The remaining technical choices are settled from the code in the design files here:

1. How overlap is forced and both orders are run (reliability-design.md, R1).
2. How clock-change dates are built (reliability-design.md, R2).
3. Where the shared race helpers live (logical-components.md).
