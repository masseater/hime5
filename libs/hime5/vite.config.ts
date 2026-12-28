import { addonTest, addonTasks } from "@r_masseater/msch/addon-tasks";
import { cargoInputs } from "@r_masseater/msch/cargo-inputs";
import { library } from "@r_masseater/msch/library";
import { addonFileOf } from "@r_masseater/vpa-lintframe/addon";
import { defineConfig } from "vite-plus";
import type { UserConfig } from "vite-plus";

type TaskDefinition = NonNullable<NonNullable<UserConfig["run"]>["tasks"]>[string];

const directoryOf = (profile: string): string => {
  if (profile === "release") {
    return "native/release";
  }
  return "native";
};

const bloodFor = (profile: string): TaskDefinition => {
  const file = `${directoryOf(profile)}/${addonFileOf("hime5-blood")}`;
  return {
    command: `blood build --emit cdylib --${profile} -o ../../${file}`,
    cwd: "native/blood",
    cache: { input: ["native/blood/**"], output: [file] },
  };
};

const addonFor = (
  profile: string,
  inputs: Awaited<ReturnType<typeof cargoInputs>>,
): TaskDefinition => ({
  command: `build-addon --profile ${profile}`,
  dependsOn: [`blood:${profile}`],
  cache: { input: [...inputs], output: [`${directoryOf(profile)}/hime5.*.node`] },
});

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
      verify: { command: [], dependsOn: ["build"] },
      ...(await addonTasks({
        directory: import.meta.dirname,
        command: "build-addon",
        crate: "hime5-analysis",
      })),
      "blood:dev": bloodFor("dev"),
      "blood:release": bloodFor("release"),
      native: addonFor("dev", await cargoInputs({ directory: import.meta.dirname })),
      "native:release": addonFor("release", await cargoInputs({ directory: import.meta.dirname })),
      "blood:test": {
        command: "blood check . && blood test .",
        cwd: "native/blood",
        dependsOn: ["blood:dev"],
        cache: { input: ["native/blood/**"], output: [] },
      },
      vitest: { command: "vp test run", dependsOn: ["native"], cache: false },
      test: { ...addonTest(), dependsOn: ["native", "cargo-test", "blood:test"] },
    },
  },
});
