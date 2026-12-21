// The token map: how a ported file's CSS variables become Pomade's. manifest.ts names the files it is
// applied to, each with a map of its own. It is whole and exact: a variable the map leaves out, and an
// entry the file never reads, are problems the port stops at.

export type TokenMap = {
  /** Upstream's variable to Pomade's, both without the `--`; one that keeps its name is listed too. */
  readonly names: Readonly<Record<string, string>>;
  /** Variables whose name the code computes, `var(--${expression})`: the expression, and each value's token. */
  readonly computed?: Readonly<Record<string, Readonly<Record<string, string>>>>;
};

const VARIABLE = /var\(--(?:\$\{([^{}]*)\}|([\w-]+))\)/g;

export function applyTokenMap(text: string, { names, computed = {} }: TokenMap): { text: string; problems: string[] } {
  const problems: string[] = [];
  const read = new Set<string>();
  const mapped = text.replace(VARIABLE, (whole: string, expression: string | undefined, name: string | undefined) => {
    const key = expression ?? name ?? "";
    if (expression !== undefined && Object.hasOwn(computed, key)) {
      read.add(key);
      const values = Object.entries(computed[key] ?? {}).map(([value, token]) => `${value}: "${token}"`);
      return `var(--\${{ ${values.join(", ")} }[${key}]})`;
    }
    if (expression === undefined && Object.hasOwn(names, key)) {
      read.add(key);
      return `var(--${names[key] ?? ""})`;
    }
    problems.push(`reads ${whole}, which its token map does not name`);
    return whole;
  });
  for (const key of [...Object.keys(names), ...Object.keys(computed)]) {
    if (!read.has(key)) problems.push(`does not read ${key}, which its token map names`);
  }
  if (text.split("var(").length !== [...text.matchAll(VARIABLE)].length + 1) problems.push("reads a CSS variable in a form the token map does not know");
  return { text: mapped, problems };
}
