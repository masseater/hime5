# Concept Linter

Follow `mstyle`, a skill in the `mstyle` plugin of [masseater/agent-plugins](github:masseater/agent-plugins) that says which skills to load in each situation. The project settings of Claude Code enable that plugin and `mstyle-principles`, and `vp install` puts the other skills in `.agents/skills/`.

Each workspace has its own AGENTS.md describing it and the rules that apply only there. Read it before changing that workspace.

This repository holds a concept linter for the `vite.config.ts` of a Vite+ repository and the official rules that run on it. [masseater/ecosystems](github:masseater/ecosystems) uses it only through npm.

## Tech stack

The base stack is TypeScript 7, Effect, Rust and Vite+.

## Commands

- `vp run verify` runs every check in this repository except the tests. The pre-push hook and the stop hook run it.
- `vp run ci` runs verify and every test. The `verify` workflow runs it on each push to main; tests do not run before a push.
- To run one test, run `vp test run <file>` in that package's directory.
- After a change, run `vp test run --since-last-run` at the repository root to run only the tests the change affects.
- Leave versions alone in a pull request. On each push to main, the `release` workflow runs `msch publish dispatch`, which starts the `publish` workflow for every workspace whose version is not out yet and whose dependencies are out with no change since their release, and `msch publish propose`, which opens or updates the release pull request that raises the versions of the workspaces changed since their last release, by Conventional Commits. To publish one workspace by hand, dispatch `publish` on main with its directory under `libs/`.

## Rules

- Build every check of the repository into msch. Do not create checks anywhere else.
- A directory under `libs/` is named after its npm package, so `libs/<name>` is `@r_masseater/<name>`.
- Rust crates depend on the lintframe crate of masseater/vpa by its git tag, never by a path.
- The workspace that holds the shared reading of a repository is private and published only inside the linter's bundle. Do not publish it on its own.
