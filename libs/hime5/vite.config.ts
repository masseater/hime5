import { library } from "@r_masseater/msch/library";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: { oracles: true },
  pack: await library({
    directory: import.meta.dirname,
    tsconfig: "tsconfig.build.json",
    dts: true,
  }),
  test: {
    include: ["src/**/*.test.ts"],
    isolate: false,
    testTimeout: 600_000,
    server: {
      deps: {
        inline: ["@effect/vitest"],
      },
    },
  },
  run: {
    tasks: {
      test: { command: "vp test run", cache: lockedCache() },
      verify: { command: [], dependsOn: ["build"] },
      build: { command: "vp pack", cache: lockedCache() },
    },
  },
});
