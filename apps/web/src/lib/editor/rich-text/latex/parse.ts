import { parseSyntax, type SyntaxNode } from "@texfolia/lint";
import type { Mark, Node as ProseMirrorNode, Schema } from "@tiptap/pm/model";

import { SourceWriter } from "../source-map";
import {
  headingLevels,
  type LatexInlineKind,
  latexSchema,
  type RawBlockKind,
} from "./schema";
import {
  blockSource,
  latexBlockSeparator,
  serializeLatex,
  unescapeUrl,
  writeInline,
} from "./serialize";

/**
 * Shows the Rust core's LaTeX syntax tree in the visual schema. The result
 * always serializes back to exactly the same source: each block and inline
 * group is checked, and anything that does not round-trip becomes a raw node
 * holding its text.
 */

const listEnvironments = new Set(["itemize", "enumerate", "description"]);
const textEnvironments = new Set([
  "quote",
  "quotation",
  "verse",
  "abstract",
  "center",
  "flushleft",
  "flushright",
]);
const figureEnvironments = new Set([
  "figure",
  "figure*",
  "wrapfigure",
  "SCfigure",
]);
const tableEnvironments = new Set(["table", "table*", "longtable", "tabular"]);

const markCommands: Record<string, string> = {
  textbf: "bold",
  textit: "italic",
  emph: "italic",
  texttt: "code",
};
const textMacros: Record<string, string> = {
  "\\textbackslash{}": "\\",
  "\\textasciicircum{}": "^",
  "\\textasciitilde{}": "~",
};
const citeCommand = /^[A-Za-z]*[Cc]ite[A-Za-z]*$/;
const refCommand =
  /^(?:ref|eqref|autoref|cref|Cref|crefrange|pageref|nameref|vref|label)$/;

const isWhiteSpace = (node: SyntaxNode | undefined) =>
  node?.kind === "space" || node?.kind === "newline" || node?.kind === "blank";

const isEnvironment = (node: SyntaxNode) =>
  node.kind === "environment" || node.kind === "math-environment";

const isHeading = (node: SyntaxNode) =>
  node.kind === "command" && Object.hasOwn(headingLevels, node.name);

/** Whether a node at the start of a line begins its own block. */
const startsBlock = (node: SyntaxNode) =>
  isEnvironment(node) ||
  isHeading(node) ||
  node.kind === "display-math" ||
  // An unmatched \begin or \end.
  (node.kind === "stray" && node.name !== "");

/** The index of the line's end: the next line break, or the last node's. */
function lineEnd(nodes: SyntaxNode[], index: number) {
  while (
    index < nodes.length &&
    nodes[index]!.kind !== "newline" &&
    nodes[index]!.kind !== "blank"
  )
    index++;
  return index;
}

/** An environment's body, without the white space it starts with. */
function bodyOf(environment: SyntaxNode) {
  const body = environment.children.filter(
    ({ from }) => from >= environment.inner.from,
  );
  return withoutLeadingSpace(body, environment.inner.to);
}

function withoutLeadingSpace(nodes: SyntaxNode[], end: number) {
  const first = nodes.findIndex((node) => !isWhiteSpace(node));
  return first < 0
    ? { nodes: [], from: end }
    : { nodes: nodes.slice(first), from: nodes[first]!.from };
}

class VisualDocument {
  constructor(
    readonly source: string,
    readonly schema: Schema,
  ) {}

  slice({ from, to }: { from: number; to: number }) {
    return this.source.slice(from, to);
  }

  atom(kind: LatexInlineKind, raw: string) {
    return this.schema.nodes.latex!.create({ kind, raw });
  }

  raw(raw: string, kind: RawBlockKind, gap = "") {
    return this.schema.nodes.rawBlock!.create({ raw, kind, gap });
  }

  emptyParagraph(gap = "") {
    return this.schema.nodes.paragraph!.create({ gap });
  }

  /** Checks a block against its source, or keeps the source raw. */
  checked(node: ProseMirrorNode, source: string, kind: RawBlockKind) {
    try {
      if (blockSource(node) === source) return node;
    } catch {
      // A node the schema rejects stays raw.
    }
    return this.raw(source, kind);
  }

  /** The blocks of nodes that don't start with white space. */
  blocks(nodes: SyntaxNode[]): ProseMirrorNode[] {
    if (!nodes.length) return [this.emptyParagraph()];
    const blocks: ProseMirrorNode[] = [];
    let index = 0;
    while (index < nodes.length) {
      const [end, node] = this.block(nodes, index);
      index = end;
      while (isWhiteSpace(nodes[index])) index++;
      const gap = this.source.slice(nodes[end - 1]!.to, nodes[index - 1]!.to);
      blocks.push(
        node.type.create({ ...node.attrs, gap }, node.content, node.marks),
      );
    }
    return blocks;
  }

  /** The block at `index`, and the index of the first node after it. */
  block(nodes: SyntaxNode[], index: number): [number, ProseMirrorNode] {
    const node = nodes[index]!;
    if (node.kind === "comment") {
      let end = index + 1;
      while (
        nodes[end]?.kind === "newline" &&
        nodes[end + 1]?.kind === "comment"
      )
        end += 2;
      return [end, this.raw(this.sourceOf(nodes, index, end), "comment")];
    }
    const line = lineEnd(nodes, index);
    const alone = nodes
      .slice(index + 1, line)
      .every(({ kind }) => kind === "space");
    if (
      alone &&
      (node.kind === "math-environment" || node.kind === "display-math")
    )
      return [
        index + 1,
        this.schema.nodes.mathBlock!.create({ raw: this.slice(node) }),
      ];
    if (isEnvironment(node)) {
      const end = alone ? index + 1 : line;
      const source = this.sourceOf(nodes, index, end);
      return [end, this.environment(node, source)];
    }
    if (node.kind === "stray" && node.name)
      return [line, this.raw(this.sourceOf(nodes, index, line), "environment")];
    if (isHeading(node)) {
      const heading = this.heading(node, nodes.slice(index + 1, line));
      if (heading) return [line, heading];
    }
    return this.paragraph(nodes, index);
  }

  sourceOf(nodes: SyntaxNode[], start: number, end: number) {
    return this.source.slice(nodes[start]!.from, nodes[end - 1]!.to);
  }

  heading(node: SyntaxNode, rest: SyntaxNode[]) {
    const title = node.children.at(-1);
    const options = node.children.slice(0, -1);
    // Only labels and comments may follow, or the line is a run-in paragraph.
    if (
      title?.kind !== "group" ||
      options.length > 1 ||
      !rest.every(
        ({ kind, name, children }) =>
          kind === "space" ||
          kind === "comment" ||
          (kind === "command" && name === "label" && children.length > 0),
      )
    )
      return null;
    const to = rest.at(-1)?.to ?? node.to;
    return this.checked(
      this.schema.nodes.heading!.create(
        {
          command: node.name,
          star: this.source.slice(
            node.from + 1 + node.name.length,
            node.children[0]!.from,
          ),
          short: options[0] ? this.slice(options[0]) : "",
          suffix: this.source.slice(node.to, to),
        },
        this.inline(title.children),
      ),
      this.source.slice(node.from, to),
      "command",
    );
  }

  paragraph(nodes: SyntaxNode[], index: number): [number, ProseMirrorNode] {
    let end = index + 1;
    while (end < nodes.length) {
      const { kind } = nodes[end]!;
      const next = nodes[end + 1];
      if (
        kind === "blank" ||
        (kind === "newline" && (!next || startsBlock(next)))
      )
        break;
      end++;
    }
    const source = this.sourceOf(nodes, index, end);
    const content = this.inline(nodes.slice(index, end));
    const plain = content.every(
      (node) =>
        node.type.name === "latex" &&
        ["raw", "comment", "newline", "linebreak"].includes(
          String(node.attrs.kind),
        ),
    );
    if (plain && content.length) return [end, this.raw(source, "command")];
    return [
      end,
      this.checked(
        this.schema.nodes.paragraph!.create({}, content),
        source,
        "source",
      ),
    ];
  }

  /** An environment, whose `source` runs on to the end of its last line. */
  environment(node: SyntaxNode, source: string) {
    const { name } = node;
    const close = source.slice(node.inner.to - node.from);
    if (listEnvironments.has(name)) {
      const list = this.list(node, close);
      if (list) return this.checked(list, source, "environment");
    }
    if (textEnvironments.has(name)) {
      const body = bodyOf(node);
      return this.checked(
        this.schema.nodes.environment!.create(
          { name, open: this.source.slice(node.from, body.from), close },
          this.blocks(body.nodes),
        ),
        source,
        "environment",
      );
    }
    return this.raw(
      source,
      figureEnvironments.has(name)
        ? "figure"
        : tableEnvironments.has(name)
          ? "table"
          : "environment",
    );
  }

  list(node: SyntaxNode, close: string) {
    const { nodes, from } = bodyOf(node);
    const items: number[] = [];
    nodes.forEach(({ kind, name }, index) => {
      if (kind === "command" && name === "item") items.push(index);
    });
    if (items[0] !== 0) return null;
    return this.schema.nodes.list!.create(
      {
        environment: node.name,
        open: this.source.slice(node.from, from),
        close,
      },
      items.map((start, index) => {
        const end = items[index + 1];
        const body = withoutLeadingSpace(
          nodes.slice(start + 1, end),
          end === undefined ? node.inner.to : nodes[end]!.from,
        );
        return this.schema.nodes.item!.create(
          { prefix: this.source.slice(nodes[start]!.from, body.from) },
          this.blocks(body.nodes),
        );
      }),
    );
  }

  /** Inline content, with no marks from around it. */
  inline(nodes: SyntaxNode[]): ProseMirrorNode[] {
    const content: ProseMirrorNode[] = [];
    let text = "";
    const push = (...added: ProseMirrorNode[]) => {
      if (text) content.push(this.schema.text(text));
      text = "";
      content.push(...added);
    };
    for (const node of nodes) {
      const raw = this.slice(node);
      switch (node.kind) {
        case "text":
        case "space":
          for (const char of raw)
            if (char === "~") text += "\u00A0";
            else if ("}&#^_\u00A0".includes(char)) push(this.atom("raw", char));
            else text += char;
          break;
        case "escape":
          if ("%$&#_{}".includes(raw[1] ?? "\\")) text += raw[1];
          else push(this.atom("raw", raw));
          break;
        case "newline":
        case "blank":
          push(this.atom("newline", raw));
          break;
        case "line-break":
          push(this.atom("linebreak", raw));
          break;
        case "comment":
          push(this.atom("comment", raw));
          break;
        case "inline-math":
        case "display-math":
        case "math-environment":
          push(this.atom("math", raw));
          break;
        case "command":
          if (Object.hasOwn(textMacros, raw)) text += textMacros[raw];
          else push(...this.command(node, raw));
          break;
        default:
          push(this.atom("raw", raw));
      }
    }
    push();
    return content;
  }

  command(node: SyntaxNode, raw: string): ProseMirrorNode[] {
    const { name, children } = node;
    const [first, second] = children;
    const markName = markCommands[name];
    if (markName && first?.kind === "group")
      return this.marked(
        raw,
        this.schema.marks[markName]!.create({ command: name }),
        first,
      );
    if (
      name === "href" &&
      first?.kind === "group" &&
      second?.kind === "group"
    ) {
      const url = this.slice(first.inner);
      return this.marked(
        raw,
        this.schema.marks.link!.create({ href: unescapeUrl(url), source: url }),
        second,
      );
    }
    const kind: LatexInlineKind = !first
      ? "raw"
      : name === "url"
        ? "url"
        : citeCommand.test(name)
          ? "cite"
          : refCommand.test(name)
            ? "ref"
            : "raw";
    return [this.atom(kind, raw)];
  }

  /** A formatting group, or its raw source if it does not round-trip. */
  marked(raw: string, mark: Mark, group: SyntaxNode) {
    const nodes = this.inline(group.children).map((node) =>
      node.mark(mark.addToSet(node.marks)),
    );
    try {
      const paragraph = this.schema.nodes.paragraph!.create({}, nodes);
      const writer = new SourceWriter();
      writeInline(paragraph, 0, writer);
      if (nodes.length && writer.out === raw) return nodes;
    } catch {
      // Falls through to raw.
    }
    return [this.atom("raw", raw)];
  }

  document(): ProseMirrorNode[] {
    const { source } = this;
    const nodes = parseSyntax(source);
    const index = nodes.findIndex(
      ({ kind, name, from }) =>
        name === "document" &&
        (kind === "environment" ||
          (kind === "stray" && source.startsWith("\\begin", from))),
    );
    if (index < 0) {
      const body = withoutLeadingSpace(nodes, source.length);
      const blank = body.from
        ? [this.emptyParagraph(source.slice(0, body.from))]
        : [];
      return body.nodes.length || !blank.length
        ? [...blank, ...this.blocks(body.nodes)]
        : blank;
    }
    const root = nodes[index]!;
    // Without its \end, the body is the rest of the file.
    const closed = root.kind === "environment";
    const bodyFrom = closed ? root.inner.from : root.to;
    const body = closed
      ? bodyOf(root)
      : withoutLeadingSpace(nodes.slice(index + 1), source.length);
    const blocks = [
      this.raw(
        source.slice(0, bodyFrom),
        "preamble",
        source.slice(bodyFrom, body.from),
      ),
      ...this.blocks(body.nodes),
    ];
    if (closed) {
      const end = source.slice(root.inner.to);
      const raw = end.trimEnd();
      blocks.push(this.raw(raw, "end", end.slice(raw.length)));
    }
    return blocks;
  }
}

/**
 * Verifies that every adjacent top-level block pair keeps its exact source gap
 * under `latexBlockSeparator`, avoiding a redundant full-document serialization.
 */
function separatorsMatch(doc: ProseMirrorNode): boolean {
  const count = doc.childCount;
  for (let i = 0; i < count - 1; i++) {
    const child = doc.child(i);
    const next = doc.child(i + 1);
    if (latexBlockSeparator(child, next) !== String(child.attrs.gap ?? "")) {
      return false;
    }
  }
  return true;
}

/**
 * The visual document of some LaTeX source. In a browser, `initLint` from
 * `@texfolia/lint` has to finish first.
 */
export function parseLatex(source: string, schema: Schema = latexSchema) {
  const blocks = new VisualDocument(source, schema).document();
  try {
    const doc = schema.nodes.doc!.create(null, blocks);
    doc.check();
    // Every block is already verified by `checked()` or kept raw; checking
    // block separators is O(blocks) and avoids a redundant 3rd full-doc
    // serialization in production (still assert full round-trip in DEV).
    if (
      separatorsMatch(doc) &&
      (!import.meta.env?.DEV || serializeLatex(doc) === source)
    ) {
      return doc;
    }
  } catch {
    // Falls back to one raw block.
  }
  return schema.nodes.doc!.create(null, [
    schema.nodes.rawBlock!.create({ raw: source, kind: "source", gap: "" }),
  ]);
}
