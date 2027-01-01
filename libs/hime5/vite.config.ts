import { SCRIPT_EXTENSIONS, TEST_FILE_MARKER } from "@r_masseater/glossary";
import { addonTest, addonTasks } from "@r_masseater/msch/addon-tasks";
import { library } from "@r_masseater/msch/library";
import { Array as Arr, pipe } from "effect";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: { oracles: true },
  pack: await library({
    directory: import.meta.dirname,
    tsconfig: "tsconfig.build.json",
    dts: true,
  }),
  test: {
    include: pipe(
      SCRIPT_EXTENSIONS,
      Arr.map((extension) => `src/**/*${TEST_FILE_MARKER}${extension}`),
    ),
    isolate: false,
    testTimeout: 600_000,
  },
  run: {
    tasks: {
      verify: { command: [], dependsOn: ["build"] },
      ...(await addonTasks({
        directory: import.meta.dirname,
        command: "build-addon",
        crate: "hime5-analysis",
      })),
      test: addonTest(),
    },
  },
});
