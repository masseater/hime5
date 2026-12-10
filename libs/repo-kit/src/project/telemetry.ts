import { Array as Arr, Effect, Number as Num, Option, String as Str, pipe } from "effect";

import type { API } from "#/compiler.ts";
import { RepositoryFiles } from "#/repository-files.ts";

/** @hime5 repo-kit.telemetry.rss-prefix */
const RSS_PREFIX = "VmRSS:";

/** @hime5 repo-kit.telemetry.rss-suffix */
const RSS_SUFFIX = " kB";

/** @hime5 repo-kit.telemetry.bytes-per-kib */
const BYTES_PER_KIB = 1024;

/** @hime5 repo-kit.telemetry.unknown-rss */
const UNKNOWN_RSS = 0;

const kibibytesOn = (line: string): Option.Option<string> => {
  if (!Str.startsWith(RSS_PREFIX)(line) || !Str.endsWith(RSS_SUFFIX)(line)) {
    return Option.none();
  }
  const body = Str.slice(RSS_PREFIX.length, line.length - RSS_SUFFIX.length)(line);
  return Option.liftPredicate(Str.trim(body), Str.isNonEmpty);
};

const kibibytesIn = (status: string): Option.Option<string> =>
  pipe(Str.split("\n")(status), Arr.findFirst(kibibytesOn));

const residentBytesOf = (pid: string): Effect.Effect<number, never, RepositoryFiles> =>
  Effect.gen(function* residentBytes() {
    const files = yield* RepositoryFiles;
    const status = yield* files.readFile(`/proc/${pid}/status`);
    return pipe(
      status,
      Option.flatMap(kibibytesIn),
      Option.flatMap(Num.parse),
      Option.map((kib) => kib * BYTES_PER_KIB),
      Option.getOrElse(() => UNKNOWN_RSS),
    );
  });

/** @hime5 repo-kit.telemetry.child-pids */
const childPids = Effect.gen(function* childPids() {
  const files = yield* RepositoryFiles;
  const pid = String(process.pid);
  const children = yield* files.readFile(`/proc/${pid}/task/${pid}/children`);
  return pipe(
    children,
    Option.map((text) => pipe(Str.trim(text), Str.split(" "), Arr.filter(Str.isNonEmpty))),
    Option.getOrElse((): readonly string[] => []),
  );
});

/** @hime5 repo-kit.telemetry.annotate-memory */
const annotateMemory = Effect.gen(function* annotateMemory() {
  const own = yield* residentBytesOf(String(process.pid));
  const pids = yield* childPids;
  const children = yield* Effect.forEach(pids, (pid) => residentBytesOf(pid), { concurrency: 1 });
  const { heapUsed } = process.memoryUsage();
  yield* Effect.annotateCurrentSpan({
    "process.memory.rss": own,
    "process.memory.heap_used": heapUsed,
    "msch.compiler.memory.rss": Num.sumAll(children),
  });
});

export const annotateResources = (api: API): Effect.Effect<void, never, RepositoryFiles> =>
  Effect.gen(function* annotateCompiler() {
    yield* annotateMemory;
    const { totals } = api.getTimingInfo();
    yield* Effect.annotateCurrentSpan({
      "msch.compiler.requests": totals.requestCount,
      "msch.compiler.round_trip_ms": totals.roundTripMs,
      "msch.compiler.server_ms": totals.serverTimeMs,
    });
  });
