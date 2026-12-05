# Delivery Planning Questions

Already settled, so not asked: one Bolt (one build pass ending in something that runs) per unit, one squash-merged pull request each (team rules and the initial request); no scoring model; nothing outside the owner blocks the work.

## Q1. [Delivery lead] Build order

In what order should the five units be built, one after another? The "never load a deleted family again" block is in U2, which waits for U1.

A. U1, U2, U3, U4, U5: riskiest first, and the block needed before real data comes as early as it can (Recommended)
B. U4 first, then U1, U2, U3, U5: a smaller unit first to get one merged quickly; the block comes later
X. Other (please specify)

[Answer]: A
