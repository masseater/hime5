import { library } from "@r_masseater/msch/library";
import { LOCKED } from "@r_masseater/msch/locked-inputs";
import { otlp } from "@r_masseater/workers-otel/vitest-otlp";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: {
    kind: "vertical-slice-architecture",
  },
  plugins: [otlp()],
  pack: await library({ directory: import.meta.dirname, tsconfig: "tsconfig.build.json" }),
  test: {
    include: ["src/**/*.test.ts"],
    isolate: false,
    testTimeout: 30_000,
    server: {
      deps: {
        inline: ["@effect/vitest"],
      },
    },
  },
  run: {
    tasks: {
      test: { command: "vp test run", cache: LOCKED },
      verify: { command: [], dependsOn: ["build"] },
      build: { command: "vp pack", cache: LOCKED },
    },
  },
});
