import { expect, test } from "vite-plus/test";

import { NODE_MODULES, RepositoryFiles, cacheDirectoryOf } from "./repository-files.ts";

test("cacheDirectoryOf places tool cache directories under node_modules/.cache", () => {
  expect(cacheDirectoryOf("msch")).toStrictEqual([NODE_MODULES, ".cache", "msch"]);
  expect(RepositoryFiles.key).toBe("@r_masseater/repo-kit/repository-files/RepositoryFiles");
});
