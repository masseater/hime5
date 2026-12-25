import type { withProject } from "@r_masseater/repo-kit/project";

export {
  isObjectType,
  listConfigFiles,
  mentions,
  openWorkspace,
  packageDirectoryOf,
  withProject,
} from "@r_masseater/repo-kit/project";

export type Workspace = Parameters<typeof withProject>[0];

export type Project = Parameters<Parameters<ReturnType<ReturnType<typeof withProject>>>[0]>[0];
