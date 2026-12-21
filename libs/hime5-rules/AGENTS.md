# @r_masseater/hime5-rules

This workspace holds the official rules of the hime5 concept linter and the functions that turn them into `hime5` settings (`recommended()`, `concepts()`). It uses only what `@r_masseater/hime5` exports, the same as a rule that a repository writes itself, and it enables no rule by itself: a rule runs once a function is in `extends`. The function names the plugin it registers (`concepts`).

- Every rule is a concept check that `@r_masseater/hime5` runs once for the repository; a rule here selects the problems of its name from `Concepts`. Add a new check as a new rule here and in `concepts()`, and name its problems in `@r_masseater/hime5`.
- `glossary-literal-only` and the stricter `owned-literal` depend on the `glossary` setting of the `hime5` key; with no `glossary` the first reports nothing and the second keeps to owners of two or more values.
- <skill:@r_masseater/hime5-rules#fix-concept-findings> is the fix guidance for every rule here. Keep it in step with the messages of the checks, and keep its task check passing.
