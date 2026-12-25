import { SCRIPT_EXTENSIONS, TSCONFIG_FILE } from "@r_masseater/glossary";
import { endsWithAny } from "@r_masseater/quinvaro";
import { Array as Arr, String as Str, pipe } from "effect";

const TYPESCRIPT_EXTENSIONS = pipe(SCRIPT_EXTENSIONS, Arr.filter(Str.includes("ts")));

export const isTypeScriptFile = (file: string): boolean => endsWithAny(TYPESCRIPT_EXTENSIONS)(file);

export const typeScriptPathspecs = (): readonly string[] =>
  pipe(
    TYPESCRIPT_EXTENSIONS,
    Arr.map((extension) => `*${extension}`),
  );

export const inspectedGlobs = (): readonly string[] =>
  pipe(
    [TSCONFIG_FILE, ...typeScriptPathspecs()],
    Arr.map((name) => `**/${name}`),
  );
