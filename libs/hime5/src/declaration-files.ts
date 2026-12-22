/** @hime5 hime5.declaration-files.declaration-suffixes */
const DECLARATION_SUFFIXES = [".d.ts", ".d.mts", ".d.cts"] as const;

export const declarationSuffixes = (): typeof DECLARATION_SUFFIXES => DECLARATION_SUFFIXES;
