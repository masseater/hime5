import { mentions, withProject } from "@r_masseater/repo-kit/project";
import type { Workspace } from "@r_masseater/repo-kit/project";
import { Array as Arr, Effect, pipe } from "effect";

import { OWNER_TAG } from "./concept-tags.ts";
import { combineOwnerScans, ownersIn } from "./owners.ts";

/**
 * Collects the concept owners declared across the projects whose sources mention the concept tag.
 */
export const scanOwners = Effect.fn("scanOwners")(function* scanOwners(
  workspace: Workspace,
  configPaths: readonly string[],
) {
  const ownerConfigs = yield* pipe(
    configPaths,
    Effect.filter(mentions(`@${OWNER_TAG}`)(workspace.compiler)),
  );
  const scans = yield* Effect.forEach(
    ownerConfigs,
    (configPath) =>
      withProject(workspace)(configPath)((project) => Effect.sync(() => ownersIn(project))),
    { concurrency: 1 },
  );
  return combineOwnerScans(Arr.getSomes(scans));
});
