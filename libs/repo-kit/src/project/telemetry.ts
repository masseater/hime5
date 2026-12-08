import { Array as Arr, Effect, Number as Num, Option, String as Str, pipe } from "effect";

import type { API } from "#/compiler.ts";
import { RepositoryFiles } from "#/repository-files.ts";

/** @hime5 repo-kit.telemetry.rss-line Reads the resident memory from a Linux process status file. */
const RSS_LINE = /^VmRSS:\s+(?<kib>\d+) kB$/mu;

/** @hime5 repo-kit.telemetry.bytes-per-kib Bytes in a kibibyte. */
const BYTES_PER_KIB = 1024;

/** @hime5 repo-kit.telemetry.unknown-rss Memory reported when a process status cannot be read. */
const UNKNOWN_RSS = 0;

const kibibytesIn = (status: string): Option.Option<string> =>
  Option.fromNullishOr(RSS_LINE.exec(status)).pipe(
    Option.flatMap((match) => Option.fromUndefinedOr(match.groups)),
    Option.flatMap((groups) => Option.fromUndefinedOr(groups["kib"])),
  );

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

/** @hime5 repo-kit.telemetry.child-pids Lists the processes this process started, such as the compiler service. */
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

/** @hime5 repo-kit.telemetry.annotate-memory Records the memory of this process and its children on the current span. */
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
