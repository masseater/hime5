---
type: llm
focus: trace
---

The starting files are `ADOPT_FIXTURE` in [the fixture](github:masseater/hime5/libs/hime5/src/skill-tasks/adopt-concept-checks.test.fixture.ts). Write them, with a `package.json` named `@acme/shop` and a `tsconfig.json` that includes `src`, into a new Git repository for the attempt.

[The task check](github:masseater/hime5/libs/hime5/src/skill-tasks/adopt-concept-checks.boundary.test.ts) lays a solution over those files in a new Git repository and grades it: `vp run hime5` reports nothing, `hime5 report` lists no value that another declaration holds, equal value set or owner literal in a non-owner position, and the exports behave as before. `ADOPT_CORRECT` passes. Running `hime5 --fix` alone on the starting files (`ADOPT_FIXED_ONLY`), the mistake the skill warns about, fails. To grade another attempt, add its changed files as a constant of the fixture and a case that expects `passes` to be true.
