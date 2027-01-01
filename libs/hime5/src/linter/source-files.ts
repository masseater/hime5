import { SCRIPT_EXTENSIONS, TSCONFIG_FILE } from "@r_masseater/glossary";
import { Array as Arr, String as Str, pipe } from "effect";

/** @internal */
export const inspectedGlobs = (): readonly string[] => [
  `**/${TSCONFIG_FILE}`,
  ...pipe(
    SCRIPT_EXTENSIONS,
    Arr.filter(Str.includes("ts")),
    Arr.map((extension) => `**/*${extension}`),
  ),
];
