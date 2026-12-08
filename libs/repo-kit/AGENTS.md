# @r_masseater/repo-kit

This workspace holds the parts that msch and the concept checker both use to read a repository: the files git lists, the problems a check reports, and the TypeScript project of each `tsconfig.json` with the value vocabularies of its dependencies. Published packages bundle it, so it is never published on its own.

- Keep anything that belongs to one check out of here. A check, its rules and its cache stay in the package that runs it.
