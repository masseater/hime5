import { availableParallelism, cpus } from "node:os";

import { Array as Arr, Number as Num, pipe } from "effect";

/** @hime5 repo-kit.load.none */
const NONE = 0;

/** @hime5 repo-kit.load.cpu-sample */
export interface CpuSample {
  readonly idle: number;
  readonly total: number;
}

const busyTime = (times: ReturnType<typeof cpus>[number]["times"]): number =>
  times.user + times.nice + times.sys + times.irq;

export const sampleCpu = (): CpuSample => {
  const times = pipe(
    cpus(),
    Arr.map((cpu) => cpu.times),
  );
  const idle = Num.sumAll(
    pipe(
      times,
      Arr.map((time) => time.idle),
    ),
  );
  const busy = Num.sumAll(
    pipe(
      times,
      Arr.map((time) => busyTime(time)),
    ),
  );
  return { idle, total: idle + busy };
};

export const idleCoresBetween = (before: CpuSample, after: CpuSample): number => {
  const elapsed = after.total - before.total;
  if (elapsed <= NONE) {
    return NONE;
  }
  return (availableParallelism() * (after.idle - before.idle)) / elapsed;
};
