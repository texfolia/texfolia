import type { NodeViewRendererProps } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeSelection } from "@tiptap/pm/state";
import type { EditorView, NodeView } from "@tiptap/pm/view";

import type { LatexMacroMap } from "#lib/editor/math/math.ts";
import {
  getLoadedMathRenderer,
  renderLatexMath,
  renderMathWithKatex,
} from "#lib/editor/math/renderer.ts";
import { readField } from "#lib/editor/rich-text/latex/objects.ts";

function mathParts(raw: string): {
  tex: string;
  displayMode: boolean;
  environment?: string;
} {
  const trimmed = raw.trim();
  if (trimmed.startsWith("$$") && trimmed.endsWith("$$") && trimmed.length >= 4)
    return { tex: trimmed.slice(2, -2).trim(), displayMode: true };
  if (trimmed.startsWith("$") && trimmed.endsWith("$") && trimmed.length >= 2)
    return { tex: trimmed.slice(1, -1).trim(), displayMode: false };
  const delimited = /^\\([([])([\s\S]*)\\([)\]])$/.exec(trimmed);
  if (delimited)
    return { tex: delimited[2] ?? "", displayMode: delimited[1] === "[" };
  const environment = /^\\begin\{([^{}]+)\}/.exec(trimmed)?.[1];
  if (environment) {
    if (/^(?:equation\*?|displaymath|math)$/.test(environment)) {
      const body = trimmed.slice(
        trimmed.indexOf("}") + 1,
        trimmed.lastIndexOf("\\end"),
      );
      return { tex: body, displayMode: environment !== "math" };
    }
    return { tex: trimmed, displayMode: true, environment };
  }
  return { tex: trimmed, displayMode: false };
}

/** What node views need from the editor around them. */
export type SourceEditing = {
  /** Replaces a node's source with `raw`. */
  edit: (pos: number, node: ProseMirrorNode, raw: string) => void;
  readOnly: () => boolean;
  macros?: () => LatexMacroMap;
  imageUrl?: (path: string) => string | undefined;
  /** Edits a node in a form, or says that there is none for it. */
  openForm?: (target: FormTarget) => boolean;
};

export type FormKind = "figure" | "table" | "cite";

/** A piece of source that a form edits. */
export interface FormTarget {
  kind: FormKind;
  /** The source when the form opened. */
  raw: string;
  /** The source now, unless it is no longer in the document. */
  current: () => string | undefined;
  save: (raw: string) => void;
  /** Edits it as text instead. Source that is not in the document has none. */
  openSource?: () => void;
}

const isFormKind = (kind: string): kind is FormKind =>
  kind === "figure" || kind === "table" || kind === "cite";

const openers = new WeakMap<Node, () => void>();
const pendingMathRenders = new WeakMap<Element, () => void>();
let mathObserver: IntersectionObserver | null = null;

function getMathObserver(): IntersectionObserver | null {
  if (typeof IntersectionObserver === "undefined") return null;
  if (!mathObserver) {
    mathObserver = new IntersectionObserver(
      (entries, observer) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const run = pendingMathRenders.get(entry.target);
          if (run) {
            pendingMathRenders.delete(entry.target);
            observer.unobserve(entry.target);
            run();
          }
        }
      },
      { rootMargin: "300px 0px" },
    );
  }
  return mathObserver;
}

/** Long enough for about a hundred equations, too short to notice. */
const eagerMathBudget = 50;
let eagerMathTime = 0;

/**
 * Renders math while its document is being laid out, so that it has its size
 * from the first frame. It says no once that takes too long, and what is left
 * then renders as it comes near the screen.
 */
function renderEagerly(render: () => void) {
  if (!getLoadedMathRenderer() || eagerMathTime > eagerMathBudget) return false;
  if (eagerMathTime === 0) setTimeout(() => (eagerMathTime = 0));
  const start = performance.now();
  render();
  eagerMathTime += performance.now() - start;
  return true;
}

/** Opens the source of the selected raw or math node for editing. */
export function openSelectedSource(view: EditorView) {
  const { selection } = view.state;
  if (!(selection instanceof NodeSelection)) return false;
  const dom = view.nodeDOM(selection.from);
  const open = dom ? openers.get(dom) : undefined;
  if (!open) return false;
  open();
  return true;
}

const blockLabels: Record<string, string> = {
  preamble: "Preamble",
  end: "End of document",
  comment: "Comment",
  command: "LaTeX",
  figure: "Figure",
  table: "Table",
  environment: "LaTeX",
  source: "LaTeX source",
  rule: "Rule",
};

/** The text of the first `\command{…}` argument in some source. */
function argument(raw: string, command: string) {
  const start = raw.indexOf(`\\${command}`);
  if (start === -1) return "";
  const open = raw.indexOf("{", start);
  if (open === -1) return "";
  let depth = 0;
  for (let index = open; index < raw.length; index++) {
    if (raw[index] === "\\") index++;
    else if (raw[index] === "{") depth++;
    else if (raw[index] === "}" && --depth === 0)
      return raw.slice(open + 1, index);
  }
  return "";
}

/** The last brace group of a command: a citation's keys or a label. */
function lastArgument(raw: string) {
  const match = /\{([^{}]*)\}\s*$/.exec(raw);
  return match?.[1]?.trim() ?? "";
}

function renderMath(
  target: HTMLElement,
  raw: string,
  macros: LatexMacroMap | undefined,
  isCurrent: () => boolean,
) {
  const parts = mathParts(raw);
  const show = (result: { ok: boolean; html?: string; error?: string }) => {
    if (!isCurrent()) return;
    if (result.ok && result.html) {
      // KaTeX runs with trust: false and produces sanitized HTML + MathML.
      target.innerHTML = result.html;
      delete target.dataset.error;
    } else {
      target.textContent = raw;
      target.dataset.error = result.error ?? "";
      target.title = result.error ?? "";
    }
  };
  const katex = getLoadedMathRenderer();
  if (katex) {
    show(renderMathWithKatex(katex, parts, macros));
    return;
  }
  target.textContent = raw;
  void renderLatexMath(parts, macros).then(show);
}

/**
 * Shows an atom of source (a raw block, math, a citation…) and edits it as
 * text in place, or in a form if it has one: double-click it, or select it
 * and press Enter.
 */
class SourceView implements NodeView {
  dom: HTMLElement;
  private body: HTMLElement;
  private editor: HTMLTextAreaElement | null = null;
  private renders = 0;
  private expanded = false;
  private mathVisible = false;
  private observedMath = false;
  private destroyed = false;

  constructor(
    private node: ProseMirrorNode,
    private view: EditorView,
    private getPos: () => number | undefined,
    private editing: SourceEditing,
  ) {
    const inline = node.isInline;
    this.dom = document.createElement(inline ? "span" : "div");
    this.dom.className = inline ? "rt-inline" : "rt-block";
    this.dom.contentEditable = "false";
    this.body = document.createElement(inline ? "span" : "div");
    this.body.className = "rt-body";
    this.dom.appendChild(this.body);
    this.dom.addEventListener("dblclick", (event) => {
      event.preventDefault();
      this.open();
    });
    openers.set(this.dom, () => this.open());
    this.render();
  }

  private unobserveMath() {
    if (!this.observedMath) return;
    this.observedMath = false;
    pendingMathRenders.delete(this.dom);
    mathObserver?.unobserve(this.dom);
  }

  private scheduleMathRender(target: HTMLElement, raw: string, render: number) {
    const renderNow = () =>
      renderMath(
        target,
        raw,
        this.editing.macros?.(),
        () => render === this.renders,
      );
    const observer = this.mathVisible ? null : getMathObserver();
    if (!observer) return renderNow();
    if (renderEagerly(renderNow)) {
      this.mathVisible = true;
      return;
    }
    target.textContent = raw;
    pendingMathRenders.set(this.dom, () => {
      this.observedMath = false;
      if (render !== this.renders) return;
      this.mathVisible = true;
      renderNow();
    });
    this.observedMath = true;
    observer.observe(this.dom);
  }

  private get raw() {
    return String(this.node.attrs.raw ?? "");
  }

  private get kind() {
    return this.node.type.name === "mathBlock"
      ? "math"
      : String(this.node.attrs.kind ?? "raw");
  }

  private render() {
    this.unobserveMath();
    const raw = this.raw;
    const kind = this.kind;
    const render = ++this.renders;
    this.dom.dataset.kind = kind;
    this.dom.title = this.editing.readOnly()
      ? raw
      : `${raw.length > 300 ? `${raw.slice(0, 300)}…` : raw}\n\nDouble-click or press Enter to edit`;
    const body = this.body;
    body.replaceChildren();
    delete body.dataset.error;
    if (this.node.isInline) {
      switch (kind) {
        case "math":
          this.scheduleMathRender(body, raw, render);
          return;
        case "cite":
          body.textContent = `[${lastArgument(raw)
            .split(",")
            .map((key) => key.trim())
            .join(", ")}]`;
          return;
        case "ref":
          body.textContent = raw.startsWith("\\label")
            ? `#${lastArgument(raw)}`
            : `→ ${lastArgument(raw)}`;
          return;
        case "url":
          body.textContent = lastArgument(raw);
          return;
        case "newline":
          body.textContent = " ";
          return;
        case "linebreak":
          body.appendChild(document.createElement("br"));
          return;
        case "comment":
          body.textContent = raw;
          return;
        case "image":
          body.textContent = raw;
          return;
        default:
          body.textContent = raw;
          return;
      }
    }
    const label = document.createElement("span");
    label.className = "rt-label";
    label.textContent =
      kind === "math" ? "Equation" : (blockLabels[kind] ?? "LaTeX");
    if (kind === "math") {
      const formula = document.createElement("div");
      formula.className = "rt-formula";
      this.scheduleMathRender(formula, raw, render);
      body.appendChild(formula);
      return;
    }
    if (kind === "rule") {
      body.appendChild(document.createElement("hr"));
      return;
    }
    if (kind === "figure" || kind === "table") {
      const caption = readField(argument(raw, "caption")).text;
      const path = argument(raw, "includegraphics");
      const summary = document.createElement("div");
      summary.className = "rt-summary";
      summary.appendChild(label);
      const text = document.createElement("span");
      text.textContent =
        caption || path || (kind === "figure" ? "Figure" : "Table");
      summary.appendChild(text);
      const labelKey = argument(raw, "label");
      if (labelKey) {
        const key = document.createElement("span");
        key.className = "rt-key";
        key.textContent = `#${labelKey}`;
        summary.appendChild(key);
      }
      if (kind === "figure") {
        const url = this.editing.imageUrl?.(path);
        if (url) {
          const figure = document.createElement("figure");
          const image = document.createElement("img");
          image.src = url;
          image.alt = caption || path;
          image.loading = "lazy";
          const captionElement = document.createElement("figcaption");
          captionElement.appendChild(summary);
          figure.appendChild(image);
          figure.appendChild(captionElement);
          body.appendChild(figure);
          return;
        }
      }
      body.appendChild(summary);
      if (kind === "table") {
        const tabular =
          /\\begin\{tabular\}(?:\[[^\]]*\])?\{[lcr|\s]+\}([\s\S]*?)\\end\{tabular\}/.exec(
            raw,
          )?.[1];
        const cells = tabular
          ?.replace(/\\(?:hline|toprule|midrule|bottomrule)\b/g, "")
          .split(/\\\\/)
          .map((row) => row.trim())
          .filter(Boolean);
        if (cells?.length && cells.every((row) => !/[\\{}%$]/.test(row))) {
          const table = document.createElement("table");
          table.setAttribute("aria-label", caption || "Table");
          const tbody = table.createTBody();
          for (const row of cells) {
            const tr = tbody.insertRow();
            for (const cell of row.split("&"))
              tr.insertCell().textContent = cell.trim();
          }
          body.appendChild(table);
        } else {
          const source = document.createElement("pre");
          source.textContent = raw;
          body.appendChild(source);
        }
      }
      return;
    }
    if (kind === "preamble") {
      const summary = document.createElement("button");
      summary.type = "button";
      summary.className = "rt-summary";
      const lines = raw.split("\n").length;
      summary.appendChild(label);
      summary.appendChild(
        document.createTextNode(`${lines} ${lines === 1 ? "line" : "lines"}`),
      );
      summary.setAttribute("aria-expanded", String(this.expanded));
      summary.addEventListener("mousedown", (event) => event.preventDefault());
      summary.addEventListener("click", () => {
        this.expanded = !this.expanded;
        this.render();
      });
      body.appendChild(summary);
      if (!this.expanded) return;
    }
    const pre = document.createElement("pre");
    pre.textContent = raw || " ";
    if (
      kind !== "preamble" &&
      kind !== "command" &&
      kind !== "comment" &&
      kind !== "end"
    )
      body.appendChild(label);
    body.appendChild(pre);
  }

  open() {
    if (this.editor || this.editing.readOnly()) return;
    const { kind } = this;
    const opened =
      isFormKind(kind) &&
      this.editing.openForm?.({
        kind,
        raw: this.raw,
        current: () => (this.destroyed ? undefined : this.raw),
        save: (raw) => {
          const pos = this.getPos();
          if (pos !== undefined) this.editing.edit(pos, this.node, raw);
        },
        openSource: () => this.openSource(),
      });
    if (!opened) this.openSource();
  }

  private openSource() {
    if (this.editor || this.destroyed) return;
    this.unobserveMath();
    const textarea = document.createElement("textarea");
    textarea.className = "rt-source";
    textarea.value = this.raw;
    textarea.spellcheck = false;
    textarea.setAttribute("aria-label", "LaTeX source");
    textarea.rows = Math.min(20, Math.max(1, this.raw.split("\n").length));
    if (this.node.isInline)
      textarea.style.width = `${Math.min(60, Math.max(4, this.raw.length + 2))}ch`;
    const finish = (commit: boolean) => {
      if (this.editor !== textarea) return;
      this.editor = null;
      const value = textarea.value;
      this.dom.classList.remove("is-editing");
      this.render();
      const pos = this.getPos();
      if (commit && value !== this.raw && pos !== undefined)
        this.editing.edit(pos, this.node, value);
      this.view.focus();
    };
    textarea.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
      } else if (
        event.key === "Enter" &&
        (event.metaKey ||
          event.ctrlKey ||
          (this.node.isInline && !event.shiftKey))
      ) {
        event.preventDefault();
        finish(true);
      }
    });
    textarea.addEventListener("input", () => {
      textarea.rows = Math.min(
        20,
        Math.max(1, textarea.value.split("\n").length),
      );
      if (this.node.isInline)
        textarea.style.width = `${Math.min(60, Math.max(4, textarea.value.length + 2))}ch`;
    });
    textarea.addEventListener("blur", () => finish(true));
    this.editor = textarea;
    this.dom.classList.add("is-editing");
    this.body.replaceChildren(textarea);
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  }

  update(node: ProseMirrorNode) {
    if (node.type !== this.node.type) return false;
    const changed =
      node.attrs.raw !== this.node.attrs.raw ||
      node.attrs.kind !== this.node.attrs.kind;
    this.node = node;
    if (changed) {
      this.editor = null;
      this.dom.classList.remove("is-editing");
      this.render();
    }
    return true;
  }

  selectNode() {
    this.dom.classList.add("is-selected");
  }

  deselectNode() {
    this.dom.classList.remove("is-selected");
  }

  stopEvent(event: Event) {
    return !!this.editor && this.editor.contains(event.target as Node);
  }

  ignoreMutation() {
    return true;
  }

  destroy() {
    this.destroyed = true;
    this.unobserveMath();
    openers.delete(this.dom);
  }
}

/** A heading, with the label that follows it on its line. */
export class HeadingView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private suffix: HTMLElement;

  constructor(
    private node: ProseMirrorNode,
    levels: Record<string, number>,
  ) {
    const level = levels[String(node.attrs.command)] ?? 2;
    this.dom = document.createElement(`h${level}`);
    this.dom.dataset.command = String(node.attrs.command);
    this.contentDOM = document.createElement("span");
    this.suffix = document.createElement("span");
    this.suffix.className = "rt-key";
    this.suffix.contentEditable = "false";
    this.dom.appendChild(this.contentDOM);
    this.dom.appendChild(this.suffix);
    this.renderSuffix();
  }

  private renderSuffix() {
    const labels = [
      ...String(this.node.attrs.suffix).matchAll(/\\label\{([^{}]*)\}/g),
    ].map((match) => `#${match[1]}`);
    this.suffix.textContent = labels.join(" ");
    this.suffix.hidden = !labels.length;
  }

  update(node: ProseMirrorNode) {
    if (
      node.type !== this.node.type ||
      node.attrs.command !== this.node.attrs.command
    )
      return false;
    this.node = node;
    this.renderSuffix();
    return true;
  }

  ignoreMutation(mutation: { target: Node }) {
    return this.suffix.contains(mutation.target);
  }
}

export function sourceViewRenderer(editing: SourceEditing) {
  return ({ node, view, getPos }: NodeViewRendererProps) =>
    new SourceView(node, view, getPos, editing);
}
