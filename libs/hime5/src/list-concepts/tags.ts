import {
  getJSDocTags,
  getTextOfJSDocComment,
  isCallExpression,
  isInterfaceDeclaration,
  isObjectLiteralExpression,
  isPropertyAssignment,
  isSourceFile,
  isTypeAliasDeclaration,
  isVariableDeclaration,
  isVariableStatement,
} from "@r_masseater/repo-kit/compiler";
import type {
  Checker,
  InterfaceDeclaration,
  Node,
  SourceFile,
  Type,
  TypeAliasDeclaration,
  TypeSymbol,
  VariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import { columnOf, declarationsOf, descendantsOf, lineOf } from "@r_masseater/repo-kit/syntax";
import { finiteValuesOf, literalValuesOf, schemaTypeOf } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, Order, String as Str, pipe } from "effect";

import { isModuleConst } from "#/check-concepts/index.ts";
import { ConceptKindSchema } from "#/concept-report.ts";
import type { ConceptKind, ConceptValue } from "#/concept-report.ts";
import { CONCEPT_TAG } from "#/tool-name.ts";

/** @hime5 hime5.list-tags.scanned-concept */
export interface ScannedConcept {
  readonly conceptId: string;
  readonly key: string;
  readonly declarationKey: string;
  readonly name: string;
  readonly kind: ConceptKind;
  readonly values: readonly ConceptValue[];
  readonly properties: readonly string[];
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly node: ConceptDeclaration;
}

/** @hime5 hime5.list-tags.concept-declaration */
export type ConceptDeclaration = VariableDeclaration | InterfaceDeclaration | TypeAliasDeclaration;

/** @hime5 hime5.list-tags.whitespace-chars */
const WHITESPACE_CHARS: ReadonlySet<string> = new Set([" ", "\t", "\n", "\r"]);

/** @hime5 hime5.list-tags.start-index */
const START_INDEX = 0;

/** @hime5 hime5.list-tags.fields-property */
const FIELDS_PROPERTY = "fields";

const firstTokenOf = (raw: string): string => {
  const trimmed = Str.trim(raw);
  const chars = Str.split("")(trimmed);
  return Option.match(
    Arr.findFirstIndex(chars, (ch) => WHITESPACE_CHARS.has(ch)),
    {
      onNone: () => trimmed,
      onSome: (index) => pipe(chars, Arr.take(index), Arr.join("")),
    },
  );
};

export const conceptIdsOn = (node: Node): readonly string[] =>
  pipe(
    getJSDocTags(node),
    Arr.filter((tag) => tag.tagName.text === CONCEPT_TAG),
    Arr.map((tag) => firstTokenOf(getTextOfJSDocComment(tag.comment) ?? "")),
    Arr.filter(Str.isNonEmpty),
  );

const hasTypeParameters = (node: InterfaceDeclaration | TypeAliasDeclaration): boolean =>
  Arr.isReadonlyArrayNonEmpty(Arr.fromIterable(node.typeParameters ?? []));

const isModuleType = (node: Node): node is InterfaceDeclaration | TypeAliasDeclaration =>
  (isInterfaceDeclaration(node) || isTypeAliasDeclaration(node)) &&
  isSourceFile(node.parent) &&
  !hasTypeParameters(node);

export const declarationPosKey = (file: string, pos: number): string => `${file}#${String(pos)}`;

export const symbolConceptKey = (file: string, name: string): string => `${file}#${name}`;

const objectValuesOf =
  (checker: Checker) =>
  (type: Type): Option.Option<readonly ConceptValue[]> =>
    literalValuesOf(
      pipe(
        checker.getPropertiesOfType(type),
        Arr.map((property) => checker.getTypeOfSymbol(property)),
      ),
    );

const valuesOfDeclaration =
  (checker: Checker) =>
  (node: ConceptDeclaration): readonly ConceptValue[] => {
    if (isInterfaceDeclaration(node)) {
      return [];
    }
    const type = checker.getTypeAtLocation(node.name);
    if (isTypeAliasDeclaration(node)) {
      return Option.getOrElse(finiteValuesOf(checker)(type), () => []);
    }
    return Option.getOrElse(
      finiteValuesOf(checker)(type).pipe(Option.orElse(() => objectValuesOf(checker)(type))),
      () => [],
    );
  };

const isDeclaredInside =
  (outer: Node) =>
  (symbol: TypeSymbol): boolean =>
    pipe(
      declarationsOf(symbol),
      Arr.some(
        (declaration) =>
          declaration.getSourceFile().fileName === outer.getSourceFile().fileName &&
          declaration.pos >= outer.pos &&
          declaration.end <= outer.end,
      ),
    );

const formatPropertySymbols =
  (checker: Checker, scope: Node) =>
  (symbols: readonly TypeSymbol[]): readonly string[] => {
    if (Arr.isReadonlyArrayEmpty(symbols)) {
      return [];
    }
    const entries = pipe(
      Arr.zip(symbols, checker.getTypeOfSymbol(symbols)),
      Arr.map(([symbol, propType]) => `${symbol.name}: ${checker.typeToString(propType, scope)}`),
    );
    return Arr.sort(entries, Order.String);
  };

const ownStructFieldNames =
  (checker: Checker) =>
  (node: VariableDeclaration, constType: Type): readonly string[] => {
    const fromFieldsType = Option.fromUndefinedOr(
      checker.getPropertyOfType(constType, FIELDS_PROPERTY),
    ).pipe(
      Option.map((fieldsSymbol) =>
        pipe(
          checker.getPropertiesOfType(checker.getTypeOfSymbol(fieldsSymbol)),
          Arr.filter(isDeclaredInside(node)),
          Arr.map((symbol) => symbol.name),
        ),
      ),
    );
    if (Option.isSome(fromFieldsType)) {
      return fromFieldsType.value;
    }
    return pipe(
      descendantsOf(node),
      Arr.filter(isCallExpression),
      Arr.flatMap((call) => call.arguments),
      Arr.filter(isObjectLiteralExpression),
      Arr.flatMap((literal) => literal.properties),
      Arr.filter(isPropertyAssignment),
      Arr.map((prop) => prop.name.getText()),
      Arr.dedupe,
    );
  };

const schemaStructPropertiesOf =
  (checker: Checker) =>
  (node: VariableDeclaration): readonly string[] => {
    const constType = checker.getTypeAtLocation(node.name);
    return Option.match(
      schemaTypeOf(checker)(constType).pipe(
        Option.filter((type) => !type.isUnionType() && !checker.isArrayLikeType(type)),
      ),
      {
        onNone: (): readonly string[] => [],
        onSome: (decodedType) => {
          const ownNames = ownStructFieldNames(checker)(node, constType);
          const symbols = Arr.getSomes(
            pipe(
              ownNames,
              Arr.map((name) =>
                Option.fromUndefinedOr(checker.getPropertyOfType(decodedType, name)),
              ),
            ),
          );
          return formatPropertySymbols(checker, node)(symbols);
        },
      },
    );
  };

const declaredTypePropertiesOf =
  (checker: Checker) =>
  (node: InterfaceDeclaration | TypeAliasDeclaration): readonly string[] => {
    const type = checker.getTypeAtLocation(node.name);
    if (type.isUnionType() || checker.isArrayLikeType(type)) {
      return [];
    }
    const symbols = pipe(checker.getPropertiesOfType(type), Arr.filter(isDeclaredInside(node)));
    return formatPropertySymbols(checker, node)(symbols);
  };

const propertiesOfDeclaration =
  (checker: Checker) =>
  (node: ConceptDeclaration): readonly string[] => {
    if (isVariableDeclaration(node)) {
      return schemaStructPropertiesOf(checker)(node);
    }
    return declaredTypePropertiesOf(checker)(node);
  };

const kindOfDeclaration = (node: ConceptDeclaration): ConceptKind => {
  if (isVariableDeclaration(node)) {
    return ConceptKindSchema.enums.const;
  }
  if (isInterfaceDeclaration(node)) {
    return ConceptKindSchema.enums.interface;
  }
  return ConceptKindSchema.enums.type;
};

const conceptDeclarationsIn = (sourceFile: SourceFile): readonly ConceptDeclaration[] =>
  pipe(
    sourceFile.statements,
    Arr.fromIterable,
    Arr.flatMap((statement): readonly ConceptDeclaration[] => {
      if (isVariableStatement(statement)) {
        return pipe(
          statement.declarationList.declarations,
          Arr.fromIterable,
          Arr.filter(isModuleConst),
        );
      }
      if (isModuleType(statement)) {
        return [statement];
      }
      return [];
    }),
  );

export const scanConceptsInFile =
  (checker: Checker) =>
  (sourceFile: SourceFile, normalizedFile: string): readonly ScannedConcept[] =>
    pipe(
      conceptDeclarationsIn(sourceFile),
      Arr.flatMap((node) => {
        const ids = conceptIdsOn(node);
        const firstId = Arr.get(ids, START_INDEX);
        if (Option.isNone(firstId)) {
          return [];
        }
        const name = node.name.getText();
        return [
          {
            conceptId: firstId.value,
            key: symbolConceptKey(normalizedFile, name),
            declarationKey: declarationPosKey(normalizedFile, node.pos),
            name,
            kind: kindOfDeclaration(node),
            values: valuesOfDeclaration(checker)(node),
            properties: propertiesOfDeclaration(checker)(node),
            file: normalizedFile,
            line: lineOf(node),
            column: columnOf(node),
            node,
          } satisfies ScannedConcept,
        ];
      }),
    );
