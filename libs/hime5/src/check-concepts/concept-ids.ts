import { Array as Arr, Option, String as Str, pipe } from "effect";
import { basename, extname } from "pathe";

/** @hime5 hime5.check-concepts.concept-ids.source-directory */
const SOURCE_DIRECTORY = "src";

/** @hime5 hime5.check-concepts.concept-ids.index-module */
const INDEX_MODULE = "index";

/** @hime5 hime5.check-concepts.concept-ids.scope-prefix */
const SCOPE_PREFIX = "@";

/** @hime5 hime5.check-concepts.concept-ids.path-separator */
const PATH_SEPARATOR = "/";

/** @hime5 hime5.check-concepts.concept-ids.id-separator */
const ID_SEPARATOR = ".";

/** @hime5 hime5.check-concepts.concept-ids.word-separator */
const WORD_SEPARATOR = "_";

/** @hime5 hime5.check-concepts.concept-ids.kebab-separator */
const KEBAB_SEPARATOR = "-";

/** @hime5 hime5.check-concepts.concept-ids.id-parts */
export interface IdParts {
  readonly packageName: string;
  readonly modulePath: string;
  readonly symbol: string;
}

export const kebabOf = (text: string): string =>
  pipe(Str.configCase(text), Str.toLowerCase, Str.replaceAll(WORD_SEPARATOR, KEBAB_SEPARATOR));

const unscoped = (packageName: string): string => {
  if (!Str.startsWith(SCOPE_PREFIX)(packageName)) {
    return packageName;
  }
  return Option.match(Str.indexOf(PATH_SEPARATOR)(packageName), {
    onNone: () => packageName,
    onSome: (index) => Str.slice(index + PATH_SEPARATOR.length)(packageName),
  });
};

const withoutSourceDirectory = (segments: readonly string[]): readonly string[] =>
  Arr.match(segments, {
    onEmpty: (): readonly string[] => [],
    onNonEmpty: (nonEmpty) => {
      if (Arr.headNonEmpty(nonEmpty) === SOURCE_DIRECTORY) {
        return Arr.tailNonEmpty(nonEmpty);
      }
      return nonEmpty;
    },
  });

const withFileModule = (segments: readonly string[]): readonly string[] =>
  Arr.matchRight(segments, {
    onEmpty: (): readonly string[] => [],
    onNonEmpty: (init, last) => {
      const module = basename(last, extname(last));
      if (module === INDEX_MODULE) {
        return init;
      }
      return [...init, module];
    },
  });

const moduleSegmentsOf = (modulePath: string): readonly string[] =>
  pipe(
    Str.split(modulePath, PATH_SEPARATOR),
    withoutSourceDirectory,
    withFileModule,
    Arr.map(kebabOf),
  );

export const conceptIdOf = ({ packageName, modulePath, symbol }: IdParts): Option.Option<string> =>
  pipe(
    Option.some(kebabOf(symbol)),
    Option.filter(Str.isNonEmpty),
    Option.map((name) =>
      pipe(
        [kebabOf(unscoped(packageName)), ...moduleSegmentsOf(modulePath), name],
        Arr.filter(Str.isNonEmpty),
        Arr.join(ID_SEPARATOR),
      ),
    ),
  );
