import { addonTest, addonTasks } from "@r_masseater/msch/addon-tasks";
import { library } from "@r_masseater/msch/library";
import { defineConfig } from "vite-plus";

export default defineConfig({
  presets: {
    oracles: true,
  },
  pack: await library({
    directory: import.meta.dirname,
    dts: true,
  }),
  test: {
    isolate: false,
    testTimeout: 600_000,
  },
  run: {
    tasks: {
      ...(await addonTasks({
        directory: import.meta.dirname,
        command: "build-addon",
      })),
      test: addonTest(),
    },
  },
});
