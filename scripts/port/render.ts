// Builds the text every ported file must have, from the verbatim upstream copies and manifest.ts. A
// ported file differs from its upstream copy in exactly these ways, and in no other:
//
// 1. Cuts: a top-level statement that nothing kept reads is left out whole, with its comments. No
//    statement is ever changed inside.
// 2. Imports and re-exports: a name nothing kept reads is dropped, and a module path is written as the
//    kit's relative one, to the ported file or to its stand-in, which also drops the import's attributes.
// 3. Exports: an entry that upstream declares without `export` is exported by one last line.
// 4. Types: an optional member the manifest names is wider.
// 5. The word map (wordMap.ts), the same as Crew's.
// 6. The token map (tokenMap.ts): in the files the manifest names, a CSS variable of Infinitary's is
//    written as Pomade's.
//
// So the cuts are declared by the manifest's entries, and a sentence changed by hand, in the ported
// file or in the upstream copy, shows as a difference.

import { posix } from "node:path";

import ts from "typescript";

import { applyTokenMap, type TokenMap } from "./tokenMap.ts";
import { applyWordMap } from "./wordMap.ts";

/** Reads a repo file by its path from the repo's root; undefined when it does not exist. */
export type ReadFile = (path: string) => string | undefined;

/** An optional member as upstream writes it, alone or with the text it is written as. */
export type WidenedMember = string | readonly [member: string, as: string];

export const UPSTREAM_ROOT = "upstream/infinitary";
export const PORTED_ROOT = "src/cards/ported";
export const LOCAL_ROOT = "src/cards/local";

/** `src/shared/risk.ts` under a root of the kit's: `<root>/shared/risk.ts`; a JSON file's module is `.ts`. */
export function placeOf(root: string, upstream: string): string {
  return `${root}/${upstream.replace(/^src\//, "").replace(/\.json$/, ".ts")}`;
}

type Binding = { readonly local: string; readonly imported: string; readonly typeOnly: boolean };
type Statement = {
  readonly node: ts.Statement;
  /** The names it declares at the top level. */
  readonly declares: readonly string[];
  /** The names it reads, wherever they come from. */
  readonly reads: ReadonlySet<string>;
};
type Module = {
  readonly source: ts.SourceFile;
  readonly statements: readonly Statement[];
};
/** What is kept of one file: whole statements, and names of its import and export lists. */
type Kept = { readonly statements: Set<Statement>; readonly bindings: Map<Statement, Set<string>> };

export type Rendered = {
  /** Upstream path to the ported file's text. */
  readonly files: ReadonlyMap<string, string>;
  readonly standIns: ReadonlySet<string>;
  readonly problems: readonly string[];
};

export function renderPort(
  read: ReadFile,
  entries: Readonly<Record<string, readonly string[]>>,
  standIns: Readonly<Record<string, string>>,
  widened: Readonly<Record<string, readonly WidenedMember[]>> = {},
  tokens: Readonly<Record<string, TokenMap>> = {},
): Rendered {
  const problems: string[] = [];
  const modules = new Map<string, Module | undefined>();
  const kept = new Map<string, Kept>();
  const usedStandIns = new Set<string>();

  const moduleAt = (path: string): Module | undefined => {
    if (!modules.has(path)) {
      const text = read(`${UPSTREAM_ROOT}/${path}`);
      if (text === undefined) problems.push(`${UPSTREAM_ROOT}/${path} is missing: run npm run cards:port`);
      modules.set(path, text === undefined ? undefined : parse(path, text));
    }
    return modules.get(path);
  };
  const keptOf = (path: string): Kept => {
    let entry = kept.get(path);
    if (!entry) kept.set(path, (entry = { statements: new Set(), bindings: new Map() }));
    return entry;
  };

  /** Whether `path` exports `name`, in its own words or through a re-export. */
  const provides = (path: string, name: string): boolean => {
    if (path in standIns) return false;
    return (moduleAt(path)?.statements ?? []).some((statement) => {
      if (statement.declares.includes(name)) return true;
      const { node } = statement;
      if (!ts.isExportDeclaration(node)) return false;
      if (node.exportClause) return exportBindings(node).some((binding) => binding.local === name);
      const from = targetOf(path, node);
      return from !== undefined && provides(from, name);
    });
  };

  const keepBinding = (path: string, statement: Statement, binding: Binding, from: string | undefined): void => {
    const { statements, bindings } = keptOf(path);
    statements.add(statement);
    const names = bindings.get(statement) ?? new Set();
    bindings.set(statement, names);
    if (names.has(binding.local)) return;
    names.add(binding.local);
    if (from === undefined) return;
    if (from in standIns) usedStandIns.add(from);
    else if (binding.imported === "*") problems.push(`${path} imports ${from} whole: give it a stand-in`);
    else keepName(from, binding.imported);
  };

  /**
   * Keeps what `name` means in the file: its declaration, its import or its re-export. Another module
   * that reads a re-exported name does not need the file's own import of it.
   */
  const keepName = (path: string, name: string, inside = false): void => {
    const module = moduleAt(path);
    if (!module) return;
    let found = false;
    const reexported =
      !inside &&
      module.statements.some(
        ({ node }) => ts.isExportDeclaration(node) && node.moduleSpecifier && exportBindings(node).some(({ local }) => local === name),
      );
    for (const statement of module.statements) {
      const { node } = statement;
      if (statement.declares.includes(name)) {
        found = true;
        keepStatement(path, statement);
      } else if (ts.isImportDeclaration(node)) {
        if (reexported) continue;
        const binding = importBindings(node).find((candidate) => candidate.local === name);
        if (!binding) continue;
        found = true;
        keepBinding(path, statement, binding, targetOf(path, node));
      } else if (ts.isExportDeclaration(node) && node.exportClause) {
        const binding = exportBindings(node).find((candidate) => candidate.local === name);
        if (!binding) continue;
        found = true;
        keepBinding(path, statement, binding, targetOf(path, node));
        if (!node.moduleSpecifier && binding.imported !== name) keepName(path, binding.imported, true);
      }
    }
    if (found) return;
    for (const statement of module.statements) {
      const from = ts.isExportDeclaration(statement.node) && !statement.node.exportClause ? targetOf(path, statement.node) : undefined;
      if (from === undefined || !provides(from, name)) continue;
      keptOf(path).statements.add(statement);
      keepName(from, name);
      return;
    }
    problems.push(`${path} has no top-level name ${name}`);
  };

  const keepStatement = (path: string, statement: Statement): void => {
    const { statements } = keptOf(path);
    if (statements.has(statement)) return;
    statements.add(statement);
    const known = namesOf(moduleAt(path));
    for (const name of statement.reads) if (known.has(name)) keepName(path, name, true);
  };

  for (const [path, names] of Object.entries(entries)) for (const name of names) keepName(path, name);

  const files = new Map<string, string>();
  for (const [path, entry] of [...kept].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const module = moduleAt(path);
    if (!module) continue;
    let text = textOf(path, module, entry, entries[path] ?? [], standIns);
    for (const wider of widened[path] ?? []) {
      const [member, as] = typeof wider === "string" ? [wider, `${wider} | undefined`] : wider;
      if (text.split(`  ${member};`).length !== 2) problems.push(`${path} does not hold the type member \`${member}\` once`);
      text = text.replace(`  ${member};`, () => `  ${as};`);
    }
    const map = tokens[path];
    if (map) {
      const mapped = applyTokenMap(text, map);
      problems.push(...mapped.problems.map((problem) => `${path} ${problem}`));
      text = mapped.text;
    }
    files.set(path, text);
  }
  return { files, standIns: usedStandIns, problems };
}

function textOf(
  path: string,
  { source, statements }: Module,
  kept: Kept,
  entries: readonly string[],
  standIns: Readonly<Record<string, string>>,
): string {
  const parts: string[] = [];
  let end = 0;
  for (const statement of statements) {
    const { node } = statement;
    const start = end;
    end = endOfLine(source.text, node.end);
    if (!kept.statements.has(statement)) continue;
    const listed = kept.bindings.get(statement);
    if (!listed && !ts.isExportDeclaration(node)) {
      parts.push(source.text.slice(start, end));
      continue;
    }
    const lead = source.text.slice(start, node.getStart(source));
    parts.push(`${lead}${listText(path, source, node, listed, standIns)}`);
  }
  const unexported = statements
    .filter(({ node }) => !isExported(node))
    .flatMap(({ node, declares }) =>
      declares
        .filter((name) => entries.includes(name))
        .map((name) => (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node) ? `type ${name}` : name)),
    );
  if (unexported.length > 0) parts.push(`\n\nexport { ${unexported.join(", ")} };`);
  return `${applyWordMap(parts.join("").trim())}\n`;
}

/** An import or export list with the kept names alone and the kit's module path. */
function listText(
  path: string,
  source: ts.SourceFile,
  node: ts.Statement,
  listed: ReadonlySet<string> | undefined,
  standIns: Readonly<Record<string, string>>,
): string {
  if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) return node.getText(source);
  let text = node.getText(source);
  const specifier = node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) ? node.moduleSpecifier : undefined;
  if (specifier) {
    const target = targetOf(path, node);
    if (target !== undefined) {
      const to = placeOf(target in standIns ? LOCAL_ROOT : PORTED_ROOT, target);
      const relative = posix.relative(posix.dirname(placeOf(PORTED_ROOT, path)), to).replace(/\.tsx?$/, ".js");
      const at = specifier.getStart(source) - node.getStart(source);
      text = `${text.slice(0, at)}"${relative.startsWith(".") ? relative : `./${relative}`}"${text.slice(at + specifier.getText(source).length)}`;
    }
  }
  if (node.attributes) text = `${text.slice(0, text.lastIndexOf(node.attributes.getText(source))).trimEnd()};`;
  const list = ts.isImportDeclaration(node) ? node.importClause?.namedBindings : node.exportClause;
  if (!listed || !list || !(ts.isNamedImports(list) || ts.isNamedExports(list))) return text;
  if (list.elements.length === listed.size) return text;
  const names = list.elements.filter((element) => listed.has(element.name.text)).map((element) => element.getText(source));
  const from = list.getStart(source) - node.getStart(source);
  return `${text.slice(0, from)}{ ${names.join(", ")} }${text.slice(from + list.getText(source).length)}`;
}

function parse(path: string, text: string): Module {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.ES2022, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  return {
    source,
    statements: source.statements.map((node) => ({ node, declares: declaredBy(node), reads: readBy(node) })),
  };
}

function namesOf(module: Module | undefined): ReadonlySet<string> {
  const names = new Set<string>();
  for (const { node, declares } of module?.statements ?? []) {
    for (const name of declares) names.add(name);
    if (ts.isImportDeclaration(node)) for (const { local } of importBindings(node)) names.add(local);
  }
  return names;
}

function declaredBy(node: ts.Statement): string[] {
  if (ts.isVariableStatement(node)) {
    return node.declarationList.declarations.flatMap(({ name }) => (ts.isIdentifier(name) ? [name.text] : []));
  }
  const named =
    ts.isFunctionDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isEnumDeclaration(node);
  return named && node.name ? [node.name.text] : [];
}

/** Every identifier a statement reads as a name in scope; a name it only writes as a key is none. */
function readBy(statement: ts.Statement): Set<string> {
  const names = new Set<string>();
  if (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) return names;
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) {
      const { parent } = node;
      const isKey =
        (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
        (ts.isQualifiedName(parent) && parent.right === node) ||
        ((ts.isPropertyAssignment(parent) ||
          ts.isPropertySignature(parent) ||
          ts.isMethodDeclaration(parent) ||
          ts.isMethodSignature(parent) ||
          ts.isPropertyDeclaration(parent) ||
          ts.isGetAccessorDeclaration(parent)) &&
          parent.name === node) ||
        (ts.isBindingElement(parent) && parent.propertyName === node);
      if (!isKey) names.add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(statement);
  return names;
}

function importBindings(node: ts.ImportDeclaration): Binding[] {
  const clause = node.importClause;
  if (!clause) return [];
  const typeOnly = clause.phaseModifier === ts.SyntaxKind.TypeKeyword;
  const bindings: Binding[] = clause.name ? [{ local: clause.name.text, imported: "default", typeOnly }] : [];
  const named = clause.namedBindings;
  if (named && ts.isNamespaceImport(named)) bindings.push({ local: named.name.text, imported: "*", typeOnly });
  if (named && ts.isNamedImports(named)) bindings.push(...named.elements.map((element) => listed(element, typeOnly)));
  return bindings;
}

function exportBindings(node: ts.ExportDeclaration): Binding[] {
  const clause = node.exportClause;
  return clause && ts.isNamedExports(clause) ? clause.elements.map((element) => listed(element, node.isTypeOnly)) : [];
}

function listed(element: ts.ImportSpecifier | ts.ExportSpecifier, typeOnly: boolean): Binding {
  return { local: element.name.text, imported: (element.propertyName ?? element.name).text, typeOnly: typeOnly || element.isTypeOnly };
}

/** The upstream file an import or re-export reads; undefined for a package or a list with no module. */
function targetOf(path: string, node: ts.ImportDeclaration | ts.ExportDeclaration): string | undefined {
  const specifier = node.moduleSpecifier;
  if (!specifier || !ts.isStringLiteral(specifier)) return undefined;
  const target = specifier.text.startsWith("@shared/")
    ? `src/shared/${specifier.text.slice("@shared/".length)}`
    : specifier.text.startsWith(".")
      ? posix.join(posix.dirname(path), specifier.text)
      : undefined;
  return target === undefined || /\.(tsx?|json)$/.test(target) ? target : `${target}.ts`;
}

function isExported(node: ts.Statement): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword);
}

/** A comment after a statement on its last line belongs to that statement. */
function endOfLine(text: string, at: number): number {
  const newline = text.indexOf("\n", at);
  const rest = text.slice(at, newline === -1 ? text.length : newline);
  return /^\s*(\/\/.*)?$/.test(rest) ? at + rest.length : at;
}
