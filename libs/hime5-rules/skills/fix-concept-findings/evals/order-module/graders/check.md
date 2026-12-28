---
type: llm
focus: trace
---

The starting files are `FIX_FIXTURE` in [the fixture](github:masseater/hime5/libs/hime5-rules/src/skill-tasks/fix-concept-findings.test.fixture.ts). Write them, with a `package.json` named `@acme/shop` and a `tsconfig.json` that includes `src`, into a new Git repository for the attempt.

[The task check](github:masseater/hime5/libs/hime5-rules/src/skill-tasks/fix-concept-findings.boundary.test.ts) lays a solution over those files in a new Git repository and grades it: `vp run hime5` reports nothing, `hime5 report` lists no distinct value set, equal value set or owner literal in a non-owner position, and the exports behave as before. `FIX_CORRECT` passes; `FIX_DISTINCT_ALLOWANCE` and `FIX_NEW_CONCEPT_ID`, the mistakes the skill warns about, fail. To grade another attempt, add its changed files as a constant of the fixture and a case that expects `passes` to be true.
