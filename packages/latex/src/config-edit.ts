import { parse, TomlError } from "smol-toml";

import type { OffsetEdit } from "./diagnostics.js";

/** A value `editConfig` can write. `undefined` removes the key. */
export type ConfigValue = string | number | boolean | readonly string[];

/** Why `editConfig` couldn't change the file without rewriting it. */
export class ConfigEditError extends Error {
  override name = "ConfigEditError";
}

type Statement =
  | { kind: "table"; path: string[]; start: number; end: number }
  | {
      kind: "key";
      /** The key's full path, including its table's. */
      path: string[];
      /** Where the line starts, and where the value and its line end. */
      start: number;
      valueStart: number;
      valueEnd: number;
      end: number;
    };

/**
 * The single edit that sets one key of a TOML file, such as
 * `["compile", "engine"]`, keeping every comment, blank line and other key as
 * written. `undefined` removes the key, and the table's header when nothing
 * else is left in it. Returns no edit when the file already says so.
 *
 * Throws `ConfigEditError` when the file isn't valid TOML, or when the key's
 * table is written in a way a one-line edit can't reach, such as an inline
 * table: the file is left for a person to change.
 */
export function editConfig(
  text: string,
  path: readonly string[],
  value: ConfigValue | undefined,
): OffsetEdit | undefined {
  if (path.length < 2) throw new Error("editConfig needs a table and a key");
  let data: Record<string, unknown>;
  try {
    data = parse(text);
  } catch (error) {
    if (error instanceof TomlError)
      throw new ConfigEditError(
        "texfolia.toml isn't valid TOML. Fix it before changing settings here.",
      );
    throw error;
  }
  const statements = scan(text);
  const table = path.slice(0, -1);
  const key = path.at(-1)!;
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const line =
    value === undefined ? "" : `${formatKey(key)} = ${formatValue(value)}`;

  const existing = statements.find(
    (statement) => statement.kind === "key" && same(statement.path, path),
  );
  if (existing?.kind === "key") {
    if (value === undefined) return removeKey(text, statements, existing);
    const written = text.slice(existing.valueStart, existing.valueEnd);
    const next = formatValue(value);
    if (written === next || same(lookup(data, path), value)) return undefined;
    return { from: existing.valueStart, to: existing.valueEnd, text: next };
  }
  // Anything else on the path, such as `fmt.wrap = true` at the root or an
  // inline `rules = { … }`, means the key is written where a line can't go.
  const blocked = statements.some(
    (statement) =>
      statement.kind === "key" &&
      (startsWith(path, statement.path) || startsWith(statement.path, table)) &&
      !statementInTable(statements, statement, table),
  );
  if (blocked || isDefinedInline(data, table))
    throw new ConfigEditError(
      `texfolia.toml sets [${table.join(".")}] in a form Settings can't change. Edit the file directly.`,
    );
  if (value === undefined) return undefined;

  const header = statements.find(
    (statement) => statement.kind === "table" && same(statement.path, table),
  );
  if (header) {
    // After the table's last key, so the new key joins its group.
    const index = statements.indexOf(header);
    let after = header.end;
    for (const statement of statements.slice(index + 1)) {
      if (statement.kind === "table") break;
      after = statement.end;
    }
    return { from: after, to: after, text: `${eol}${line}` };
  }
  const end = text.length;
  const trimmed = text.replace(/\s+$/, "");
  const separator = trimmed === "" ? "" : eol + eol;
  return {
    from: trimmed.length,
    to: end,
    text: `${separator}[${table.map(formatKey).join(".")}]${eol}${line}${eol}`,
  };
}

/** Applies `editConfig`'s edit, for callers that want the whole text. */
export function applyConfigEdit(text: string, edit: OffsetEdit | undefined) {
  return edit
    ? text.slice(0, edit.from) + edit.text + text.slice(edit.to)
    : text;
}

function removeKey(
  text: string,
  statements: Statement[],
  statement: Extract<Statement, { kind: "key" }>,
): OffsetEdit {
  const lineEnd = lineEndAfter(text, statement.end);
  const index = statements.indexOf(statement);
  const header = statements
    .slice(0, index)
    .findLast((candidate) => candidate.kind === "table");
  const next = statements[index + 1];
  const alone =
    header !== undefined &&
    statements[index - 1] === header &&
    (next === undefined || next.kind === "table");
  if (alone) {
    // Drop the header too, unless a comment sits between it and the key.
    const between = text.slice(header.end, statement.start);
    const after = text.slice(lineEnd, next?.start ?? text.length);
    if (/^\s*$/.test(between) && /^\s*$/.test(after)) {
      const from = lineStartBefore(text, header.start);
      const to = next ? next.start : text.length;
      // Keep one blank line between the tables on either side.
      const before = text.slice(0, from).replace(/\s+$/, "");
      return {
        from: before.length,
        to,
        text: before === "" ? "" : next ? "\n\n" : "\n",
      };
    }
  }
  return { from: statement.start, to: lineEnd, text: "" };
}

function lineStartBefore(text: string, offset: number) {
  return text.lastIndexOf("\n", offset - 1) + 1;
}

/** The offset after the line break that ends the line at `offset`. */
function lineEndAfter(text: string, offset: number) {
  const newline = text.indexOf("\n", offset);
  return newline === -1 ? text.length : newline + 1;
}

/** Whether `statement` is a key of `[table]`, written under its header. */
function statementInTable(
  statements: Statement[],
  statement: Statement,
  table: readonly string[],
) {
  const index = statements.indexOf(statement);
  const header = statements
    .slice(0, index)
    .findLast((candidate) => candidate.kind === "table");
  return (
    header !== undefined &&
    same(header.path, table) &&
    statement.path.length === table.length + 1
  );
}

function isDefinedInline(
  data: Record<string, unknown>,
  table: readonly string[],
) {
  let current: unknown = data;
  for (const key of table) {
    if (typeof current !== "object" || current === null) return true;
    current = (current as Record<string, unknown>)[key];
    if (current === undefined) return false;
  }
  return (
    typeof current !== "object" || current === null || Array.isArray(current)
  );
}

function lookup(data: Record<string, unknown>, path: readonly string[]) {
  let current: unknown = data;
  for (const key of path) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

const startsWith = (path: readonly string[], prefix: readonly string[]) =>
  prefix.length <= path.length && prefix.every((key, i) => path[i] === key);

/** A key as TOML writes it: bare when it can be. */
export function formatKey(key: string) {
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : JSON.stringify(key);
}

/** A value as TOML writes it. JSON's string escapes are valid TOML ones. */
export function formatValue(value: ConfigValue): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value))
      throw new Error("texfolia.toml settings are whole numbers");
    return String(value);
  }
  if (typeof value === "boolean") return String(value);
  return `[${value.map((item) => JSON.stringify(item)).join(", ")}]`;
}

/**
 * The tables and keys of a TOML file, in order. Only for text `smol-toml`
 * already parsed, so it can skip values without checking them.
 */
function scan(text: string): Statement[] {
  const statements: Statement[] = [];
  let table: string[] = [];
  let i = 0;
  const skipSpace = () => {
    while (text[i] === " " || text[i] === "\t") i++;
  };
  const skipLine = () => {
    skipSpace();
    if (text[i] === "#") while (i < text.length && text[i] !== "\n") i++;
  };
  const readKey = () => {
    const keys: string[] = [];
    for (;;) {
      skipSpace();
      const quote = text[i];
      if (quote === '"' || quote === "'") {
        const end = stringEnd(text, i);
        const raw = text.slice(i, end);
        keys.push(
          quote === '"' ? (JSON.parse(raw) as string) : raw.slice(1, -1),
        );
        i = end;
      } else {
        const start = i;
        while (i < text.length && /[A-Za-z0-9_-]/.test(text[i]!)) i++;
        keys.push(text.slice(start, i));
      }
      skipSpace();
      if (text[i] !== ".") return keys;
      i++;
    }
  };
  while (i < text.length) {
    const start = i;
    skipSpace();
    const char = text[i];
    if (char === "\n" || char === "\r" || char === "#" || char === undefined) {
      skipLine();
      i++;
      continue;
    }
    if (char === "[") {
      const array = text[i + 1] === "[";
      i += array ? 2 : 1;
      const path = readKey();
      i += array ? 2 : 1;
      skipLine();
      // Arrays of tables aren't settings; their keys still need skipping.
      table = array ? ["\0array", ...path] : path;
      if (!array) statements.push({ kind: "table", path, start, end: i });
      continue;
    }
    const keys = readKey();
    i++; // "="
    skipSpace();
    const valueStart = i;
    i = valueEnd(text, i);
    const valueEndAt = i;
    skipLine();
    statements.push({
      kind: "key",
      path: [...table, ...keys],
      start,
      valueStart,
      valueEnd: valueEndAt,
      end: i,
    });
  }
  return statements;
}

/** The offset after the string that starts at `start`. */
function stringEnd(text: string, start: number) {
  const quote = text[start]!;
  const triple = text.startsWith(quote.repeat(3), start);
  let i = start + (triple ? 3 : 1);
  while (i < text.length) {
    if (quote === '"' && text[i] === "\\") {
      i += 2;
      continue;
    }
    if (triple) {
      if (text.startsWith(quote.repeat(3), i)) {
        // A closing delimiter can take up to two more quotes of the string.
        let end = i + 3;
        while (text[end] === quote && end < i + 5) end++;
        return end;
      }
    } else if (text[i] === quote) return i + 1;
    i++;
  }
  return i;
}

/** The offset after the value that starts at `start`. */
function valueEnd(text: string, start: number): number {
  const char = text[start];
  if (char === '"' || char === "'") return stringEnd(text, start);
  if (char === "[" || char === "{") {
    const close = char === "[" ? "]" : "}";
    let i = start + 1;
    while (i < text.length) {
      const c = text[i];
      if (c === close) return i + 1;
      if (c === '"' || c === "'") i = stringEnd(text, i);
      else if (c === "[" || c === "{") i = valueEnd(text, i);
      else if (c === "#") while (i < text.length && text[i] !== "\n") i++;
      else i++;
    }
    return i;
  }
  let i = start;
  while (i < text.length && !/[\s#,\]}]/.test(text[i]!)) i++;
  // Dates and times can hold one space: 1979-05-27 07:32:00.
  if (
    text[i] === " " &&
    /^\d{4}-\d{2}-\d{2}$/.test(text.slice(start, i)) &&
    /\d{2}:/.test(text.slice(i + 1, i + 4))
  ) {
    i++;
    while (i < text.length && !/[\s#,\]}]/.test(text[i]!)) i++;
  }
  return i;
}
