import { cacheDirectoryOf } from "@r_masseater/repo-kit/repository-files";

import { TOOL_NAME } from "#/shared/lib/tool-name.ts";

/**
 * Folder where the checker keeps files between runs, under the user's cache home.
 * @hime5 hime5.cache-directory.tool-cache
 */
export const TOOL_CACHE = cacheDirectoryOf(TOOL_NAME);
