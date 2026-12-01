// Field-only frontmatter writes on a whole file's text — what apps call. Built on the block
// core (`block.ts`, Pomade's properties-panel logic): only the edited key's own lines change;
// every other byte of the frontmatter and the whole body stay identical.

import yaml from "js-yaml";
import { readFrontmatter } from "../protocol/frontmatter.js";
import { frontmatterExtent, UNCLOSED_FRONTMATTER } from "../protocol/frontmatter-extent.js";
import {
  addPropertyText,
  appendKeyLines,
  emitScalar,
  getKeyLines,
  hasKeyLine,
  keySpan,
  parseMapping,
  parseFrontmatter,
  removeProperty,
  setComplexKeyLines,
  setListText,
  setScalarText,
  topLevelKey,
} from "./block.js";

/** The blank lines after a block, which belong to the block in Pomade's editor split (doc-io). */
const TRAILING_BLANK_LINES_RE = /^(?:[^\S\n]*\n)*/;

/**
 * Split LF text into the frontmatter block plus the blank lines after it (`""` when none, an
 * unclosed `---` block included) and the body, as Pomade's editor does.
 */
export function splitFrontmatter(text: string): { frontmatter: string; body: string } {
  const extent = frontmatterExtent(text);
  if (extent.kind !== "block") return { frontmatter: "", body: text };
  const end = extent.end + (TRAILING_BLANK_LINES_RE.exec(text.slice(extent.end))?.[0].length ?? 0);
  return { frontmatter: text.slice(0, end), body: text.slice(end) };
}

/** A value `setField` writes: text, a finite number, a boolean, a list of text, or `null` (`key:`). */
export type FieldValue = string | number | boolean | null | readonly string[];

export type FieldWriteError =
  /** The block is not a valid YAML mapping, or a `---` first line never closes; fix it by hand. */
  | "unreadable-frontmatter"
  /** The key's lines cannot be rewritten safely: it has no line of its own the writer can locate
   *  (e.g. a key with a colon), or the written block would not read back as asked — another key
   *  changed, or the key's own value is not the one given. */
  | "unsupported-key"
  /** The key or value cannot be written (empty key, line break in the key, non-finite number). */
  | "invalid-value";

export type FieldWriteResult =
  | { ok: true; text: string; changed: boolean }
  | { ok: false; reason: FieldWriteError; message: string };

interface Parts {
  /** The LF-normalized frontmatter block, `""` when the file has none. */
  block: string;
  /** The body, raw (original line endings). */
  body: string;
  /** Write the block back with CRLF line endings. */
  crlf: boolean;
}

function fail(reason: FieldWriteError, message: string): FieldWriteResult {
  return { ok: false, reason, message };
}

/** Raw index in `raw` of LF-normalized index `normIndex` (each CRLF counts as one char). */
function rawIndex(raw: string, normIndex: number): number {
  let r = 0;
  for (let n = 0; n < normIndex; n++) r += raw.startsWith("\r\n", r) ? 2 : 1;
  return r;
}

function split(text: string): Parts | FieldWriteResult {
  const norm = text.replace(/\r\n/g, "\n");
  if (frontmatterExtent(norm).kind === "unclosed") return fail("unreadable-frontmatter", UNCLOSED_FRONTMATTER);
  const { frontmatter } = splitFrontmatter(norm);
  if (frontmatter === "") return { block: "", body: text, crlf: text.includes("\r\n") };
  const end = rawIndex(text, frontmatter.length);
  const rawBlock = text.slice(0, end);
  if (!parseFrontmatter(frontmatter).ok) return fail("unreadable-frontmatter", "the frontmatter is not a valid YAML mapping");
  return { block: frontmatter, body: text.slice(end), crlf: rawBlock.includes("\r\n") };
}

function join(original: string, parts: Parts, block: string): FieldWriteResult {
  const text = (parts.crlf ? block.replace(/\n/g, "\r\n") : block) + parts.body;
  return { ok: true, text, changed: text !== original };
}

function checkKey(parts: Parts, key: string): FieldWriteResult | null {
  if (parts.block !== "" && !hasKeyLine(parts.block, key) && Object.hasOwn(parseMapping(parts.block) ?? {}, key)) {
    return fail("unsupported-key", `"${key}" has no line of its own to edit; edit it by hand`);
  }
  return null;
}

/** Structural equality of two values js-yaml read (mappings, lists, scalars, dates, binary). */
function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && Object.is(a.getTime(), b.getTime());
  }
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  return ka.every((k) => Object.hasOwn(rb, k) && sameValue(ra[k], rb[k]));
}

/** What a written key must read back as (`readFrontmatter` values), or that it must be gone. */
type Expected = { value: unknown } | "removed";

/**
 * Re-read the block a write produced, as `before` → `after`: it must stay a mapping, every other key
 * must read exactly as before, and `key` must read back as `expected` from its own lines alone (so no
 * leftover line of the old value joins it). The guard behind "a write never returns `ok` with a block
 * that reads differently from what was asked".
 */
function readsAsAsked(before: string, after: string, key: string, expected: Expected): boolean {
  const old = before === "" ? {} : parseMapping(before);
  const next = after === "" ? {} : parseMapping(after);
  if (old === null || next === null) return false;
  if (after !== "" && !parseFrontmatter(after).ok) return false;
  const others = (m: Record<string, unknown>) => Object.keys(m).filter((k) => k !== key);
  const oldKeys = others(old);
  if (!sameValue(oldKeys.sort(), others(next).sort())) return false;
  if (!oldKeys.every((k) => sameValue(old[k], next[k]))) return false;
  if (expected === "removed") return !Object.hasOwn(next, key);
  const read = readFrontmatter(`---\n${getKeyLines(after, key)}\n---\n`);
  return "frontmatter" in read && read.frontmatter !== null && Object.hasOwn(read.frontmatter, key) && sameValue(read.frontmatter[key], expected.value);
}

/** The refusal when a write would not read back as asked. */
function unsafeWrite(key: string): FieldWriteResult {
  return fail("unsupported-key", `"${key}"'s lines cannot be rewritten without changing how the frontmatter reads; edit it by hand`);
}

/**
 * Text as a scalar that reads back as this same string under JSON_SCHEMA — quoted when plain
 * would read as a number, boolean, null or a non-finite number, or would not stay on one
 * line. Dates stay plain.
 */
function emitString(value: string): string {
  const plain = emitScalar(value);
  if (plain !== value) return plain;
  try {
    const read = yaml.load(`v: ${plain}`, { schema: yaml.JSON_SCHEMA }) as { v: unknown };
    return read.v === value ? plain : JSON.stringify(value);
  } catch {
    return JSON.stringify(value);
  }
}

function emitNumber(value: number): string | null {
  if (!Number.isFinite(value)) return null;
  const text = String(value);
  const read = readFrontmatter(`---\nv: ${text}\n---\n`);
  return "frontmatter" in read && read.frontmatter?.v === value ? text : null;
}

/**
 * Set `key` to `value` in a file's text: rewrite the key's own lines when it exists, else append
 * it at the end of the block (creating the block when the file has none). Strings are written
 * plain when that reads back as the same string, double-quoted otherwise; lists keep their flow
 * or block style.
 */
export function setField(text: string, key: string, value: FieldValue): FieldWriteResult {
  if (key === "" || /[\r\n]/.test(key)) return fail("invalid-value", "the key must be non-empty and on one line");
  let scalar: string | null = null;
  let items: string[] | null = null;
  if (Array.isArray(value)) items = (value as readonly string[]).map(emitString);
  else if (typeof value === "string") scalar = emitString(value);
  else if (typeof value === "boolean") scalar = value ? "true" : "false";
  else if (typeof value === "number") {
    scalar = emitNumber(value);
    if (scalar === null) return fail("invalid-value", `${String(value)} cannot be written as a YAML number`);
  }

  const parts = split(text);
  if (!("block" in parts)) return parts;
  const refused = checkKey(parts, key);
  if (refused) return refused;

  let block = parts.block;
  const exists = block !== "" && hasKeyLine(block, key);
  const asked: unknown = Array.isArray(value) ? [...(value as readonly string[])] : value;
  if (items) {
    if (!exists) block = addPropertyText(block, key, null);
    else if (!Array.isArray(parseMapping(block)?.[key])) block = setScalarText(block, key, null);
    block = setListText(block, key, items);
  } else if (exists) {
    block = setScalarText(block, key, scalar);
  } else {
    block = addPropertyText(block, key, scalar);
  }
  if (!readsAsAsked(parts.block, block, key, { value: asked })) return unsafeWrite(key);
  return join(text, parts, block);
}

/** Why `text` cannot be `key`'s own lines, or `null` when it can (`setKeyLines`). */
function keyLinesProblem(key: string, text: string): string | null {
  const lines = text.split("\n");
  if (topLevelKey(lines[0] ?? "") !== key) return `the text must start with the line "${key}:" at column 0`;
  if (keySpan(lines, 0)[1] !== lines.length) {
    return "every line after the first must be indented, a list item at column 0, or a blank or comment line between those";
  }
  const read = readFrontmatter(`---\n${text}\n---\n`);
  if ("frontmatterError" in read) return `the text is not valid YAML: ${read.frontmatterError}`;
  const keys = Object.keys(read.frontmatter ?? {});
  if (keys.length !== 1 || keys[0] !== key) return `the text must hold exactly one key, "${key}"`;
  return null;
}

/**
 * Set `key` to the YAML in `text` — the key's own lines, verbatim: `key:` at column 0 and its
 * value lines (a nested mapping, a list of mappings — indented or at column 0 — a block scalar,
 * blank lines inside it included). Replaces the
 * key's lines when it exists, else appends them at the end of the block (creating the block when
 * the file has none). Every other byte of the file stays. `text` may use CRLF or LF and end with
 * one line break; it is written with the file's own line endings. Refused (`invalid-value`) when
 * `text` is not exactly that key's lines as valid YAML.
 */
export function setKeyLines(text: string, key: string, keyText: string): FieldWriteResult {
  if (key === "" || /[\r\n]/.test(key)) return fail("invalid-value", "the key must be non-empty and on one line");
  const lines = keyText.replace(/\r\n/g, "\n").replace(/\n$/, "");
  const problem = keyLinesProblem(key, lines);
  if (problem) return fail("invalid-value", problem);

  const parts = split(text);
  if (!("block" in parts)) return parts;
  const refused = checkKey(parts, key);
  if (refused) return refused;

  const exists = parts.block !== "" && hasKeyLine(parts.block, key);
  const block = exists ? setComplexKeyLines(parts.block, key, lines) : appendKeyLines(parts.block, lines);
  const own = readFrontmatter(`---\n${lines}\n---\n`);
  const asked = "frontmatter" in own ? own.frontmatter?.[key] : undefined;
  if (!readsAsAsked(parts.block, block, key, { value: asked })) return unsafeWrite(key);
  if ("frontmatterError" in readFrontmatter(block)) {
    return fail("invalid-value", "the frontmatter would not stay a valid YAML mapping");
  }
  return join(text, parts, block);
}

/**
 * The raw offset where the body starts: after the frontmatter block and the blank lines that
 * follow it (Pomade's editor split), `0` without a block, `null` when a first `---` line never
 * closes. Line endings are the file's own.
 */
function bodyStart(text: string): number | null {
  const norm = text.replace(/\r\n/g, "\n");
  if (frontmatterExtent(norm).kind === "unclosed") return null;
  return rawIndex(text, splitFrontmatter(norm).frontmatter.length);
}

/** A file's body as `setBody` replaces it — everything after the frontmatter block and the blank
 *  lines that follow it, with the file's own line endings. The whole text when there is no block
 *  (an unclosed `---` block included, as Pomade's editor shows it). */
export function getBody(text: string): string {
  return text.slice(bodyStart(text) ?? 0);
}

/**
 * Replace a file's body, keeping every byte of the frontmatter block and the blank lines after
 * it. `body` is written as given (its own line endings). Without a block the whole text is the
 * body. A first `---` line that never closes is refused: the block's extent is unknown.
 */
export function setBody(text: string, body: string): FieldWriteResult {
  const start = bodyStart(text);
  if (start === null) return fail("unreadable-frontmatter", UNCLOSED_FRONTMATTER);
  const next = text.slice(0, start) + body;
  return { ok: true, text: next, changed: next !== text };
}

/** Remove `key`'s lines; removing the last key drops the whole block. A missing key changes nothing. */
export function removeField(text: string, key: string): FieldWriteResult {
  const parts = split(text);
  if (!("block" in parts)) return parts;
  if (parts.block === "") return { ok: true, text, changed: false };
  const refused = checkKey(parts, key);
  if (refused) return refused;
  const block = removeProperty(parts.block, key);
  if (!readsAsAsked(parts.block, block, key, "removed")) return unsafeWrite(key);
  return join(text, parts, block);
}
