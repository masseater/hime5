# @r_masseater/hime5-rules

This workspace holds the official rules of the hime5 concept linter and `recommended()`, which turns them into `hime5` settings. It uses only what `@r_masseater/hime5` exports, the same as a rule that a repository writes itself, and it enables no rule by itself: a rule runs once `recommended()` is in `extends`, under the plugin name `concepts`.

- Every rule is a concept check that `@r_masseater/hime5` runs once for the repository; a rule here selects the problems of its name from `Concepts`. `@r_masseater/hime5` names the problems in the type of `Problem`, and the table of descriptions here must hold each of those names, so a new check does not compile until it has its rule.
- <skill:@r_masseater/hime5-rules#fix-concept-findings> is the fix guidance for every rule here. Keep it in step with the messages of the checks, and keep its task check passing.
