# Task: bring an untagged package under the concept check

The package `@acme/shop` has never been checked by hime5. Add the check: make `hime5 .` pass and leave nothing for `hime5 report` to list.

Constraint: `MIN_ITEMS`, `MAX_ITEMS` and `isCheckoutReady` must return what they return now.

## Starting files and grading

The starting files are `ADOPT_FIXTURE` in [the fixture](../../../src/skill-tasks/concept-checks.test.fixture.ts). Write them, with a `package.json` named `@acme/shop` and a `tsconfig.json` that includes `src`, into a new Git repository for the attempt.

[The task check](../../../src/skill-tasks/concept-checks.test.ts) lays a solution over those files in a new Git repository and grades it: `hime5 .` reports nothing, `hime5 report` lists no distinct value set, equal value set or owner literal in a non-owner position, and the exports behave as before. `ADOPT_CORRECT` passes. Running `hime5 . --tag-missing` alone on the starting files, the mistake the skill warns about, fails. To grade another attempt, add its changed files as a constant of the fixture and a case that expects `passes` to be true.
