import { parseSyntax, type SyntaxNode } from "@texfolia/lint";

import { escapeLatex } from "./serialize";

/**
 * Figures, tables and citations as the forms of the visual editor see them.
 * A change is written into the source it came from: whatever a form does not
 * show, or did not change, keeps its bytes.
 */

type Range = { from: number; to: number };
type Edit = Range & { insert: string };

const slice = (source: string, { from, to }: Range) => source.slice(from, to);

function applyEdits(source: string, edits: Edit[]) {
  let out = source;
  for (const { from, to, insert } of edits.toSorted((a, b) => b.from - a.from))
    out = out.slice(0, from) + insert + out.slice(to);
  return out;
}

/** Text in a form. Text with commands in it is edited as LaTeX. */
export interface TextField {
  text: string;
  latex: boolean;
}

const emptyField: TextField = { text: "", latex: false };

const sameField = (a: TextField, b: TextField) =>
  a.text === b.text && a.latex === b.latex;

/** Reads source as the text that it prints, with math in dollar signs. */
export function readField(source: string): TextField {
  let text = "";
  for (const node of parseSyntax(source)) {
    const raw = slice(source, node);
    if (node.kind === "newline") text += " ";
    else if (node.kind === "space") text += raw;
    else if (node.kind === "text" && !/[}&#^_\u00A0]/.test(raw))
      text += raw.replaceAll("~", "\u00A0");
    else if (node.kind === "escape" && /^\\[%&#_{}]$/.test(raw)) text += raw[1];
    else if (node.kind === "inline-math" && raw.startsWith("$")) text += raw;
    else return { text: source, latex: true };
  }
  return { text, latex: false };
}

export function writeField({ text, latex }: TextField) {
  if (latex) return text;
  // A split with a capturing group puts each formula at an odd index.
  return text
    .split(/(\$[^$]+\$)/)
    .map((part, index) => (index % 2 ? part : escapeLatex(part)))
    .join("");
}

function* descendants(
  nodes: readonly SyntaxNode[],
  into: (node: SyntaxNode) => boolean = () => true,
): Generator<SyntaxNode> {
  for (const node of nodes) {
    yield node;
    if (into(node)) yield* descendants(node.children, into);
  }
}

const partEnvironments = new Set(["subfigure", "subtable", "subcaptionblock"]);

/** The caption and label of a float, where it can have them. */
interface Caption {
  caption: TextField | null;
  label: string | null;
}

interface FloatSource {
  root: SyntaxNode;
  captionAt?: SyntaxNode;
  captionInner?: Range;
  labelAt?: SyntaxNode;
  labelInner?: Range;
  fields: Caption;
}

function readFloat(raw: string): FloatSource | null {
  const [root, ...rest] = parseSyntax(raw);
  if (root?.kind !== "environment" || rest.some(({ kind }) => kind === "stray"))
    return null;
  if (!/^(?:figure|table|wrapfigure|wraptable|SCfigure)\*?$/.test(root.name))
    return { root, fields: { caption: null, label: null } };
  const own = [
    ...descendants(root.children, ({ name }) => !partEnvironments.has(name)),
  ].filter(({ kind }) => kind === "command");
  const captions = own.filter(({ name }) => name === "caption");
  if (captions.length > 1) return null;
  const [captionAt] = captions;
  const captionInner = captionAt?.children.find(
    ({ kind }) => kind === "group",
  )?.inner;
  if (captionAt && !captionInner) return null;
  const labels = own.filter(({ name }) => name === "label");
  const labelAt = labels.find(
    ({ from }) => !captionAt || from < captionAt.from || from >= captionAt.to,
  );
  const labelInner = labelAt?.children[0]?.inner;
  return {
    root,
    captionAt,
    captionInner,
    labelAt,
    labelInner,
    fields: {
      caption: captionInner
        ? readField(slice(raw, captionInner))
        : { ...emptyField },
      // A label inside the caption is edited with the caption.
      label: labelInner ? slice(raw, labelInner) : labels.length ? null : "",
    },
  };
}

/** Removes a command with the space before it. */
function removal(raw: string, { from, to }: Range): Edit {
  return { from: raw.slice(0, from).trimEnd().length, to, insert: "" };
}

function captionEdits(
  raw: string,
  float: FloatSource,
  next: Caption,
  /** Where a caption goes when there is none. */
  place: { at: number; before: string; after: string },
): Edit[] {
  const edits: Edit[] = [];
  const { captionAt, captionInner, labelAt, labelInner, fields } = float;
  let added = "";
  if (next.caption && !sameField(next.caption, fields.caption ?? emptyField)) {
    const source = writeField(next.caption);
    if (!captionInner) {
      const command = source && `\\caption{${source}}`;
      // A label names the caption before it.
      if (labelAt)
        edits.push({ from: labelAt.from, to: labelAt.from, insert: command });
      else added += command;
    } else if (source) edits.push({ ...captionInner, insert: source });
    else edits.push(removal(raw, captionAt!));
  }
  if (next.label !== null && next.label !== fields.label) {
    const label = next.label && `\\label{${next.label}}`;
    if (labelInner)
      edits.push(
        next.label
          ? { ...labelInner, insert: next.label }
          : removal(raw, labelAt!),
      );
    else if (captionAt && next.caption?.text)
      edits.push({ from: captionAt.to, to: captionAt.to, insert: label });
    else added += label;
  }
  if (added)
    edits.push({
      from: place.at,
      to: place.at,
      insert: place.before + added + place.after,
    });
  return edits;
}

/** The end of an environment's body, before the space that ends it. */
const bodyEnd = (raw: string, { inner }: SyntaxNode) =>
  inner.from + slice(raw, inner).trimEnd().length;

export const isLabel = (label: string) => /^[^{}\\%#~$^&,]*$/.test(label);

// Figures

export interface FigureImage {
  path: string;
  /** A share of the text's width such as `80%`, or a length such as `6cm`. */
  width: string;
}

export interface Figure extends Caption {
  images: FigureImage[];
}

const imagesOf = (root: SyntaxNode) =>
  [...descendants(root.children)].filter(
    ({ kind, name, children }) =>
      kind === "command" &&
      name === "includegraphics" &&
      children.at(-1)?.kind === "group",
  );

/** The `width` among the options of an image. */
function widthOf(raw: string, image: SyntaxNode) {
  const option = image.children.find(({ kind }) => kind === "option");
  if (!option) return { value: "" };
  const inner = slice(raw, option.inner);
  const match = /(^|,)\s*width\s*=\s*((?:[^,{}]|\{[^{}]*\})*?)\s*(?=,|$)/.exec(
    inner,
  );
  if (!match) return { option, value: "" };
  const from = option.inner.from + match.index;
  const to = from + match[0].length;
  const value = match[2] ?? "";
  return {
    option,
    value,
    piece: { from, to },
    at: { from: to - value.length, to },
  };
}

const relative = /^(\d*\.?\d*)\s*\\(textwidth|linewidth|columnwidth)$/;
const lengthPattern = /^\d*\.?\d+\s*(?:cm|mm|in|pt|em|ex|bp|pc)$/;

function readWidth(source: string) {
  const match = relative.exec(source);
  if (!match) return source;
  const share = match[1] ? Number(match[1]) : 1;
  return `${Number((share * 100).toFixed(2))}%`;
}

export const isWidth = (width: string) =>
  !width || /^\d*\.?\d+\s*%$/.test(width) || lengthPattern.test(width);

function writeWidth(width: string, before: string) {
  if (!width.endsWith("%")) return width;
  const share = Number((Number.parseFloat(width) / 100).toFixed(4));
  const macro = relative.exec(before)?.[2] ?? "linewidth";
  return `${share === 1 ? "" : share}\\${macro}`;
}

export function readFigure(raw: string): Figure | null {
  const float = readFloat(raw);
  if (!float) return null;
  return {
    ...float.fields,
    images: imagesOf(float.root).map((image) => ({
      path: slice(raw, image.children.at(-1)!.inner),
      width: readWidth(widthOf(raw, image).value),
    })),
  };
}

/** Writes what differs from the figure in `raw`. */
export function writeFigure(raw: string, next: Figure): string {
  const float = readFloat(raw);
  if (!float) return raw;
  const edits = captionEdits(raw, float, next, {
    at: bodyEnd(raw, float.root),
    before: "\n  ",
    after: "",
  });
  imagesOf(float.root).forEach((image, index) => {
    const wanted = next.images[index];
    if (!wanted) return;
    const path = image.children.at(-1)!;
    if (wanted.path !== slice(raw, path.inner))
      edits.push({ ...path.inner, insert: wanted.path });

    const { option, value, piece, at } = widthOf(raw, image);
    if (wanted.width === readWidth(value)) return;
    const width = writeWidth(wanted.width, value);
    if (!option) {
      const from = image.children[0]!.from;
      edits.push({ from, to: from, insert: `[width=${width}]` });
    } else if (!at) {
      const { to } = option.inner;
      const others = slice(raw, option.inner).trim();
      edits.push({ from: to, to, insert: `${others && ","}width=${width}` });
    } else if (width) edits.push({ ...at, insert: width });
    else {
      const rest = (
        raw.slice(option.inner.from, piece.from) +
        raw.slice(piece.to, option.inner.to)
      ).replace(/^\s*,/, "");
      edits.push({
        from: option.from,
        to: option.to,
        insert: rest.trim() && `[${rest}]`,
      });
    }
  });
  return applyEdits(raw, edits);
}

// Tables

interface Cell {
  lead: string;
  source: string;
  trail: string;
  /** The source as a form shows it. */
  field: TextField;
}

export interface GridRow {
  /** Rules, comments and space before the first cell. */
  before: string;
  cells: Cell[];
  /** The `\\` after the row, with its options. */
  end: string;
}

interface GridColumn {
  /** Borders and spacing before the column. */
  before: string;
  spec: string;
}

/** The parts of a `tabular`, which joined are its source. */
export interface Grid {
  /** Nothing when the columns are written in a way that forms do not edit. */
  columns: GridColumn[] | null;
  /** What follows the last column's specification. */
  columnsEnd: string;
  rows: GridRow[];
  /** What follows the last row. */
  tail: string;
}

export interface Table extends Caption {
  /** Nothing when the cells can only be edited as source. */
  grid: Grid | null;
}

const alignments = { l: "left", c: "center", r: "right" } as const;
export type Alignment = (typeof alignments)[keyof typeof alignments];

const braces = String.raw`\{(?:[^{}]|\{[^{}]*\})*\}`;
const columnPattern = new RegExp(
  String.raw`((?:[\s|]|[@!><]${braces})*)([lcrXSLCRJ]|[pmbw]${braces})`,
  "y",
);

function readColumns(spec: string) {
  const columns: GridColumn[] = [];
  let at = 0;
  for (;;) {
    columnPattern.lastIndex = at;
    const match = columnPattern.exec(spec);
    if (!match) break;
    columns.push({ before: match[1] ?? "", spec: match[2] ?? "" });
    at = columnPattern.lastIndex;
  }
  const end = spec.slice(at);
  const known = new RegExp(String.raw`^(?:[\s|]|[@!><]${braces})*$`);
  return columns.length && known.test(end) ? { columns, end } : null;
}

/** What may stand before a row's first cell. */
const rowStart = new RegExp(
  String.raw`(?:\s|%[^\n]*(?:\n|$)|\\(?:hline|toprule|midrule|bottomrule|addlinespace|specialrule${braces}${braces}${braces})(?![A-Za-z])(?:\[[^\]]*\])?|\\(?:cline|cmidrule)(?:\[[^\]]*\])?(?:\([^)]*\))?${braces})*`,
  "y",
);

function cellOf(text: string): Cell {
  const source = text.trim();
  if (!source) return { lead: text, source, trail: "", field: emptyField };
  const from = text.indexOf(source);
  return {
    lead: text.slice(0, from),
    source,
    trail: text.slice(from + source.length),
    field: readField(source),
  };
}

const gridEnvironments = new Set(["tabular", "tabular*", "tabularx"]);

function findGrid(root: SyntaxNode) {
  const found = [...descendants([root])].filter(
    ({ kind, name }) => kind === "environment" && gridEnvironments.has(name),
  );
  const [node] = found;
  if (!node || found.length > 1) return null;
  const spec = node.children.findLast(
    ({ kind, to }) => kind === "group" && to <= node.inner.from,
  );
  return spec ? { node, spec } : null;
}

function readGrid(raw: string, node: SyntaxNode, spec: SyntaxNode) {
  const { from, to } = node.inner;
  const body = node.children.filter((child) => child.from >= from);
  const rows: GridRow[] = [];
  let at = from;
  const startRow = () => {
    rowStart.lastIndex = at;
    const before = rowStart.exec(raw)?.[0] ?? "";
    at += before.length;
    return before;
  };
  let before = startRow();
  let cells: Cell[] = [];
  const endCell = (end: number) => {
    cells.push(cellOf(raw.slice(at, end)));
    at = end;
  };
  for (const child of body) {
    if (child.to <= at) continue;
    if (child.kind === "comment" || child.kind === "stray") return null;
    if (child.kind === "text") {
      for (let index = Math.max(at, child.from); index < child.to; index++) {
        if (raw[index] !== "&") continue;
        endCell(index);
        at = index + 1;
      }
    } else if (child.kind === "line-break") {
      endCell(child.from);
      rows.push({ before, cells, end: slice(raw, child) });
      cells = [];
      at = child.to;
      before = startRow();
    }
  }
  let tail = before;
  if (at < to || cells.length) {
    endCell(to);
    rows.push({ before, cells, end: "" });
    tail = "";
  }
  if (!rows.length) return null;
  const columns = readColumns(slice(raw, spec.inner));
  return {
    columns: columns?.columns ?? null,
    columnsEnd: columns?.end ?? "",
    rows,
    tail,
  } satisfies Grid;
}

const writeRows = ({ rows, tail }: Grid) =>
  rows
    .map(
      ({ before, cells, end }) =>
        before +
        cells
          .map(({ lead, source, trail }) => lead + source + trail)
          .join("&") +
        end,
    )
    .join("") + tail;

const writeColumns = (columns: GridColumn[], end: string) =>
  columns.map(({ before, spec }) => before + spec).join("") + end;

export function readTable(raw: string): Table | null {
  const float = readFloat(raw);
  if (!float) return null;
  const at = findGrid(float.root);
  const grid = at && readGrid(raw, at.node, at.spec);
  return {
    ...float.fields,
    grid: grid && writeRows(grid) === slice(raw, at!.node.inner) ? grid : null,
  };
}

/** Writes what differs from the table in `raw`. */
export function writeTable(raw: string, next: Table): string {
  const float = readFloat(raw);
  if (!float) return raw;
  const at = findGrid(float.root);
  // Above the table, and outside of anything that wraps it.
  const start =
    float.root.children.find(
      ({ from, to }) => at && from <= at.node.from && to >= at.node.to,
    )?.from ?? bodyEnd(raw, float.root);
  const edits = captionEdits(raw, float, next, {
    at: start,
    before: at ? "" : "\n  ",
    after: at ? "\n  " : "",
  });
  if (at && next.grid) {
    const { columns, columnsEnd } = next.grid;
    if (columns)
      edits.push({
        ...at.spec.inner,
        insert: writeColumns(columns, columnsEnd),
      });
    edits.push({ ...at.node.inner, insert: writeRows(next.grid) });
  }
  return applyEdits(raw, edits);
}

/** Whether LaTeX typed into a caption and label stayed in them. */
export function hasCaption(raw: string, { caption, label }: Caption) {
  const written = readFloat(raw)?.fields;
  return (
    written !== undefined &&
    writeField(written.caption ?? emptyField) ===
      writeField(caption ?? emptyField) &&
    (label === null || written.label === label)
  );
}

/** Whether LaTeX typed into cells stayed in those cells. */
export function hasCells(raw: string, { rows }: Grid) {
  const written = readTable(raw)?.grid?.rows;
  return (
    written?.length === rows.length &&
    rows.every(({ cells }, index) => {
      const found = written[index]!.cells;
      return (
        found.length === cells.length &&
        cells.every(({ source }, at) => found[at]!.source === source.trim())
      );
    })
  );
}

const changeAt = <Item>(
  items: readonly Item[],
  index: number,
  change: (item: Item) => Item,
) => items.map((item, at) => (at === index ? change(item) : item));

export function setCell(
  grid: Grid,
  row: number,
  column: number,
  field: TextField,
): Grid {
  let source = writeField(field);
  // After `\\`, a bracket or a star would be its option.
  if (!column) source = source.replace(/^[[*]/, "{$&}");
  return {
    ...grid,
    rows: changeAt(grid.rows, row, (item) => ({
      ...item,
      cells: changeAt(item.cells, column, (cell) => ({
        ...cell,
        source,
        field,
      })),
    })),
  };
}

const hasRule = (before: string) => before.trim() !== "";
const newLine = (before: string) => /\n[ \t]*$/.exec(before)?.[0] ?? "\n";

/** Adds a row before `index`, below the rules that are there. */
export function insertRow(grid: Grid, index: number): Grid {
  const rows = [...grid.rows];
  const model = rows[index] ?? rows.at(-1)!;
  const cells = model.cells.map((_, at) => ({
    lead: at ? " " : "",
    source: "",
    field: emptyField,
    trail: " ",
  }));
  const next = rows[index];
  if (next) {
    rows.splice(
      index,
      1,
      { before: next.before, cells, end: "\\\\" },
      {
        ...next,
        before: newLine(next.before),
      },
    );
    return { ...grid, rows };
  }
  const last = rows.at(-1)!;
  let { tail } = grid;
  if (!last.end) {
    // The space before the table's end is still before its end.
    tail = last.cells.at(-1)?.trail ?? "";
    rows[rows.length - 1] = {
      ...last,
      cells: changeAt(last.cells, last.cells.length - 1, (cell) => ({
        ...cell,
        trail: " ",
      })),
      end: "\\\\",
    };
  }
  rows.push({ before: newLine(last.before), cells, end: "\\\\" });
  return { ...grid, rows, tail };
}

/** Removes a row, and keeps the rules above it. */
export function deleteRow(grid: Grid, index: number): Grid {
  const rows = [...grid.rows];
  const [removed] = rows.splice(index, 1);
  if (!removed || !rows.length) return grid;
  if (!hasRule(removed.before)) return { ...grid, rows };
  const keep = (before: string) =>
    hasRule(before) ? removed.before.trimEnd() + before : removed.before;
  const next = rows[index];
  if (!next) return { ...grid, rows, tail: keep(grid.tail) };
  rows[index] = { ...next, before: keep(next.before) };
  return { ...grid, rows };
}

/** Whether columns can be added and removed without breaking a row. */
export function hasRegularColumns({ columns, rows }: Grid) {
  return (
    columns !== null &&
    rows.every(
      ({ before, cells }) =>
        cells.length === columns.length &&
        !/\\(?:cline|cmidrule)/.test(before) &&
        !cells.some(({ source }) => source.includes("\\multicolumn")),
    )
  );
}

export function insertColumn(grid: Grid, index: number): Grid {
  if (!grid.columns || !hasRegularColumns(grid)) return grid;
  const columns = [...grid.columns];
  const neighbor = columns[index] ?? columns.at(-1)!;
  const border = /^\|+$/.test(neighbor.before) && index ? neighbor.before : "";
  columns.splice(index, 0, { before: border, spec: "l" });
  if (!index && columns[1]) {
    // The table's left edge stays at its left.
    columns[0] = { before: columns[1].before, spec: "l" };
    columns[1] = {
      ...columns[1],
      before: /^\|+$/.test(columns[1].before) ? columns[1].before : "",
    };
  }
  return {
    ...grid,
    columns,
    rows: grid.rows.map((row) => {
      const cells = [...row.cells];
      cells.splice(index, 0, {
        lead: index ? " " : "",
        source: "",
        field: emptyField,
        trail: " ",
      });
      return {
        ...row,
        cells: cells.map((cell, at) => {
          if (at === index - 1 && !cell.trail) return { ...cell, trail: " " };
          if (at === index + 1 && !cell.lead) return { ...cell, lead: " " };
          return cell;
        }),
      };
    }),
  };
}

export function deleteColumn(grid: Grid, index: number): Grid {
  if (!grid.columns || grid.columns.length < 2 || !hasRegularColumns(grid))
    return grid;
  const columns = grid.columns.filter((_, at) => at !== index);
  if (!index) columns[0] = { ...columns[0]!, before: grid.columns[0]!.before };
  return {
    ...grid,
    columns,
    rows: grid.rows.map((row) => ({
      ...row,
      cells: row.cells.filter((_, at) => at !== index),
    })),
  };
}

/** How a column is aligned. Columns with a fixed width have no alignment. */
export function alignmentOf(
  { columns }: Grid,
  index: number,
): Alignment | undefined {
  const spec = columns?.[index]?.spec;
  return spec && spec in alignments
    ? alignments[spec as keyof typeof alignments]
    : undefined;
}

export function alignColumn(
  grid: Grid,
  index: number,
  alignment: Alignment,
): Grid {
  if (!grid.columns || !alignmentOf(grid, index)) return grid;
  const spec = alignment[0]!;
  return {
    ...grid,
    columns: changeAt(grid.columns, index, (column) => ({ ...column, spec })),
  };
}

// Citations

export interface Citation {
  keys: string[];
  /** Printed before the citation. Nothing where the command has no such note. */
  before: TextField | null;
  after: TextField;
}

function readCommand(raw: string) {
  const [command, ...rest] = parseSyntax(raw);
  if (command?.kind !== "command" || rest.length) return null;
  const options = command.children.slice(0, -1);
  const group = command.children.at(-1);
  if (
    group?.kind !== "group" ||
    options.length > 2 ||
    !options.every(({ kind }) => kind === "option")
  )
    return null;
  return { command, options, group };
}

export function readCitation(raw: string): Citation | null {
  const found = readCommand(raw);
  if (!found) return null;
  const { command, options, group } = found;
  const notes = options.map(({ inner }) => readField(slice(raw, inner)));
  return {
    keys: slice(raw, group.inner)
      .split(",")
      .map((key) => key.trim())
      .filter(Boolean),
    before:
      notes.length === 2
        ? notes[0]!
        : // LaTeX's own \cite takes one note, the one after.
          command.name === "cite"
          ? null
          : { ...emptyField },
    after: notes.at(-1) ?? { ...emptyField },
  };
}

export function writeCitation(raw: string, next: Citation): string {
  const found = readCommand(raw);
  const known = readCitation(raw);
  if (!found || !known) return raw;
  const { command, options, group } = found;
  const edits: Edit[] = [];
  const before = next.before ?? emptyField;
  if (
    !sameField(before, known.before ?? emptyField) ||
    !sameField(next.after, known.after)
  ) {
    const from = options[0]?.from ?? group.from;
    // A bracket in a note would end it.
    const note = (field: TextField) => {
      const source = writeField(field);
      return `[${/[[\]]/.test(source) ? `{${source}}` : source}]`;
    };
    edits.push({
      from,
      to: group.from,
      insert: before.text
        ? note(before) + note(next.after)
        : next.after.text
          ? note(next.after)
          : "",
    });
  }
  if (next.keys.join() !== known.keys.join()) {
    const separator = /,\s/.test(slice(raw, command)) ? ", " : ",";
    edits.push({ ...group.inner, insert: next.keys.join(separator) });
  }
  return applyEdits(raw, edits);
}
