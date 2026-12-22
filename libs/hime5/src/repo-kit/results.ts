import type { ownInputs } from "@r_masseater/repo-kit/results";
import type { Option } from "effect";

export {
  cachedResults,
  decodeInputs,
  encodeInputs,
  withRecordedProject,
} from "@r_masseater/repo-kit/results";

export type UnitInputs = Parameters<typeof ownInputs>[0];

export interface Recorded<Recording> {
  readonly value: Recording;
  readonly inputs: Option.Option<UnitInputs>;
}

export interface Computed<Result> {
  readonly result: Result;
  readonly inputs: Option.Option<UnitInputs>;
}
