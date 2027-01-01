import { SCRIPT_EXTENSIONS, TEST_FILE_MARKER } from "@r_masseater/glossary";
import { library } from "@r_masseater/msch/library";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { Array as Arr, pipe } from "effect";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: { oracles: true },
  pack: await library({ directory: import.meta.dirname, dts: true }),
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
      test: {
        command: "vp test run",
        dependsOn: ["@r_masseater/hime5#native"],
        cache: lockedCache(),
      },
      build: { command: "vp pack", cache: lockedCache() },
      verify: { command: [], dependsOn: ["build"] },
    },
  },
});
