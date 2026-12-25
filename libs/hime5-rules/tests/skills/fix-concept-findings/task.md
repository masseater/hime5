# Task: make the concept check pass on the order module

The repository `@acme/shop` runs `vp run hime5` in CI with `recommended()` of `@r_masseater/hime5-rules` in its `hime5` key, and it now fails on `src/orders.ts`. Make `vp run hime5` pass and leave nothing for `hime5 report` to list.

Constraints:

- Do not edit `src/order-status.ts`.
- `PAGE_SIZE`, `isOpen` and `isClosed` must return what they return now for every order status.

## Check

The starting files are `FIX_FIXTURE` in [the fixture](../../../src/skill-tasks/fix-concept-findings.test.fixture.ts). Write them, with a `package.json` named `@acme/shop` and a `tsconfig.json` that includes `src`, into a new Git repository for the attempt.

[The task check](../../../src/skill-tasks/fix-concept-findings.boundary.test.ts) lays a solution over those files in a new Git repository and grades it: `vp run hime5` reports nothing, `hime5 report` lists no distinct value set, equal value set or owner literal in a non-owner position, and the exports behave as before. `FIX_CORRECT` passes; `FIX_DISTINCT_ALLOWANCE` and `FIX_NEW_CONCEPT_ID`, the mistakes the skill warns about, fail. To grade another attempt, add its changed files as a constant of the fixture and a case that expects `passes` to be true.
