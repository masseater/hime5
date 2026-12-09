import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { dependingOn, findingsIn, jsonOf } from "./findings.test.support.ts";

/** @hime5 hime5.test.upstream-owners.manifest */
const UPSTREAM_MANIFEST = jsonOf({ name: "@r_masseater/upstream-pkg", types: "./index.d.ts" });

const upstreamWith = (manifest: string): Readonly<Record<string, string>> => ({
  "node_modules/@r_masseater/upstream-pkg/package.json": manifest,
  "node_modules/@r_masseater/upstream-pkg/index.d.ts": pipe(
    [
      "/** @hime5 upstream.status */",
      'export declare const UPSTREAM_STATUSES: readonly ["open", "closed"];',
      "export type UpstreamStatus = (typeof UPSTREAM_STATUSES)[number];",
      "/** @hime5 upstream.record */",
      "export interface UpstreamRecord {",
      "  readonly status: UpstreamStatus;",
      "}",
      "",
    ],
    Arr.join("\n"),
  ),
});

/** @hime5 hime5.test.upstream-owners.duplicate-id */
const reportsDuplicateConceptIdAgainstUpstreamDts = Effect.gen(
  function* reportsDuplicateConceptIdAgainstUpstreamDts() {
    const manifest = yield* UPSTREAM_MANIFEST;
    const packageJson = yield* dependingOn("@r_masseater/upstream-pkg");
    const findings = yield* findingsIn({
      ...upstreamWith(manifest),
      "package.json": packageJson,
      "src/local.ts": pipe(
        [
          "/** @hime5 upstream.status */",
          'export const LOCAL_STATUSES = ["pending", "done"] as const;',
          "/** @hime5 upstream.record */",
          "export interface LocalRecord {",
          "  readonly id: string;",
          "}",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([
      "src/local.ts:2 owner-annotation",
      "src/local.ts:4 owner-annotation",
    ]);
  },
);

/** @hime5 hime5.test.upstream-owners.value-and-literal */
const enforcesUpstreamDtsValueSetsAndOwnedLiterals = Effect.gen(
  function* enforcesUpstreamDtsValueSetsAndOwnedLiterals() {
    const manifest = yield* UPSTREAM_MANIFEST;
    const packageJson = yield* dependingOn("@r_masseater/upstream-pkg");
    const findings = yield* findingsIn({
      ...upstreamWith(manifest),
      "package.json": packageJson,
      "src/use.ts": pipe(
        [
          'import type { UpstreamStatus } from "@r_masseater/upstream-pkg";',
          'export type Restated = "open" | "closed";',
          'export const isOpen = (status: UpstreamStatus): boolean => status === "open";',
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual(["src/use.ts:2 owner-value-set", "src/use.ts:3 owned-literal"]);
  },
);

layer(fixtureLayer)("upstream .d.ts owners", (it) => {
  it.effect(
    "reports duplicate concept-id when downstream redefines an upstream .d.ts concept",
    () => reportsDuplicateConceptIdAgainstUpstreamDts,
  );

  it.effect(
    "enforces owner-value-set and owned-literal against upstream .d.ts owners",
    () => enforcesUpstreamDtsValueSetsAndOwnedLiterals,
  );
});
