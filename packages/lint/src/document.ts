import type { SyntaxNode, Tree } from "@lezer/common";
import { LineIndex } from "@texfolia/latex";

/**
 * Where a node is: running text, math, text inside math (`\text{…}`), or
 * somewhere rules should leave alone (a label, a URL, a package name).
 */
export type Mode = "text" | "math" | "math-text" | "skip";

export type CommandInfo = {
  /** The command with its backslash, such as `\ref`. */
  name: string;
  from: number;
  to: number;
  mode: Mode;
  /** Its `{…}` and `[…]` arguments, in order. */
  args: SyntaxNode[];
  node: SyntaxNode;
};

export type EnvironmentInfo = {
  name: string;
  /** The range of the name in `\begin{name}`. */
  from: number;
  to: number;
};

/** A token in math: `Text`, `Number`, `MathOperator` or `Punctuation`. */
export type MathToken = { node: SyntaxNode; text: string };

// Commands whose arguments are names, keys, paths or code rather than prose.
const NON_PROSE = new Set([
  "\\label",
  "\\ref",
  "\\eqref",
  "\\pageref",
  "\\vref",
  "\\cref",
  "\\Cref",
  "\\autoref",
  "\\nameref",
  "\\url",
  "\\href",
  "\\input",
  "\\include",
  "\\includeonly",
  "\\includegraphics",
  "\\usepackage",
  "\\RequirePackage",
  "\\documentclass",
  "\\bibliography",
  "\\bibliographystyle",
  "\\addbibresource",
  "\\graphicspath",
  "\\newcommand",
  "\\renewcommand",
  "\\providecommand",
  "\\DeclareMathOperator",
  "\\newenvironment",
  "\\renewenvironment",
  "\\newtheorem",
  "\\setlength",
  "\\addtolength",
  "\\setcounter",
  "\\addtocounter",
  "\\hspace",
  "\\vspace",
  "\\color",
  "\\textcolor",
  "\\pagestyle",
  "\\thispagestyle",
  "\\pagenumbering",
  "\\hypersetup",
  "\\geometry",
  "\\lstset",
  "\\tikzset",
  "\\pgfplotsset",
  "\\usetikzlibrary",
  "\\numberwithin",
  "\\verb",
  "\\tag",
]);
const CITE = /^\\[a-zA-Z]*cite[a-zA-Z]*\*?$/;

// TeX's definitions: `\def\name#1{body}`. The name, parameters and body are
// code, up to the end of the first group.
const DEFINITIONS = new Set(["\\def", "\\gdef", "\\edef", "\\xdef"]);

// Commands whose arguments are text even inside math.
const TEXT_IN_MATH = new Set([
  "\\text",
  "\\textrm",
  "\\textit",
  "\\textbf",
  "\\textsf",
  "\\texttt",
  "\\textup",
  "\\textnormal",
  "\\emph",
  "\\mbox",
  "\\hbox",
  "\\fbox",
  "\\intertext",
  "\\shortintertext",
  "\\operatorname",
  "\\operatorname*",
  "\\mathrm",
  "\\mathit",
  "\\mathsf",
  "\\mathtt",
  "\\mathbf",
  "\\mathcal",
  "\\mathbb",
  "\\mathfrak",
  "\\mathscr",
]);

// Environments whose bodies are code, not prose.
const CODE_ENVS = new Set([
  "tikzpicture",
  "pgfpicture",
  "pspicture",
  "circuitikz",
  "forest",
  "axis",
  "filecontents",
  "filecontents*",
]);

const MASK = "\0";

/** Whitespace without a blank line: what may sit between a command and its arguments. */
const ARGUMENT_GAP = /^[ \t]*(?:\r?\n[ \t]*)?$/;

/**
 * One LaTeX file as the rules see it: the text, its tree, and what one walk
 * over the tree found.
 */
export class LintDocument {
  readonly text: string;
  readonly tree: Tree;
  /**
   * `text` with everything but running prose replaced by `\0`, keeping
   * offsets and line breaks: commands, braces, math, comments, verbatim and
   * arguments that aren't prose. Text rules match against this.
   */
  readonly prose: string;
  readonly commands: CommandInfo[] = [];
  /** Where each `{…}` or `[…]` that is an argument of a command or `\begin` starts. */
  readonly argumentStarts = new Set<number>();
  readonly environments: EnvironmentInfo[] = [];
  readonly mathTokens: MathToken[] = [];
  /** `$$…$$` and `\[…\]`. */
  readonly displayMath: SyntaxNode[] = [];
  readonly comments: { from: number; to: number }[] = [];
  #index: LineIndex | undefined;
  readonly #masked: [number, number][] = [];

  constructor(text: string, tree: Tree) {
    this.text = text;
    this.tree = tree;
    this.#visit(tree.topNode, "text");
    this.prose = this.#mask();
  }

  get index(): LineIndex {
    return (this.#index ??= new LineIndex(this.text));
  }

  /** Whether `\frenchspacing` appears anywhere, so periods don't add space. */
  get frenchSpacing(): boolean {
    return this.commands.some(({ name }) => name === "\\frenchspacing");
  }

  #visit(parent: SyntaxNode, mode: Mode) {
    // Arguments of commands seen so far among these children, by offset.
    const argModes = new Map<number, Mode>();
    // The end of a `\def`, whose parts are siblings of it.
    let skipUntil = -1;
    for (let node = parent.firstChild; node; node = node.nextSibling) {
      const { from, to } = node;
      if (from < skipUntil) {
        this.#masked.push([from, to]);
        continue;
      }
      switch (node.name) {
        case "Comment":
          this.comments.push({ from, to });
          this.#masked.push([from, to]);
          break;
        case "InlineVerbatim":
        case "VerbatimEnvironment":
          this.#masked.push([from, to]);
          break;
        case "BeginEnv":
        case "BeginMathEnv":
        case "BeginVerbatimEnv": {
          this.#masked.push([from, to]);
          const name = node.getChild("EnvName");
          if (name)
            this.environments.push({
              name: this.text.slice(name.from, name.to).trim(),
              from: name.from,
              to: name.to,
            });
          // `\begin{tabular}{cc}`: the column spec isn't prose.
          for (const arg of this.#args(node)) {
            argModes.set(arg.from, "skip");
            this.argumentStarts.add(arg.from);
          }
          break;
        }
        case "EndEnv":
          this.#masked.push([from, to]);
          break;
        case "Environment": {
          const name = node.getChild("BeginEnv")?.getChild("EnvName");
          if (name && CODE_ENVS.has(this.text.slice(name.from, name.to).trim()))
            this.#masked.push([from, to]);
          else this.#visit(node, mode);
          break;
        }
        case "InlineMath":
        case "DisplayMath":
        case "MathEnvironment":
          if (node.name === "DisplayMath") this.displayMath.push(node);
          this.#masked.push([from, to]);
          this.#visit(node, mode === "skip" ? "skip" : "math");
          break;
        case "Command": {
          this.#masked.push([from, to]);
          const name = this.text.slice(from, to);
          const args = this.#args(node);
          this.commands.push({ name, from, to, mode, args, node });
          for (const arg of args) this.argumentStarts.add(arg.from);
          if (DEFINITIONS.has(name)) {
            let body = node.nextSibling;
            while (body && body.name !== "BracedGroup") body = body.nextSibling;
            skipUntil = body?.to ?? parent.to;
            break;
          }
          const argMode: Mode | undefined =
            NON_PROSE.has(name) || CITE.test(name)
              ? "skip"
              : mode === "math" && TEXT_IN_MATH.has(name)
                ? "math-text"
                : undefined;
          if (argMode) for (const arg of args) argModes.set(arg.from, argMode);
          break;
        }
        case "BracedGroup":
        case "OptionalArgument": {
          const argMode = mode === "skip" ? "skip" : argModes.get(from);
          if (argMode === "skip") this.#masked.push([from, to]);
          else this.#visit(node, argMode ?? mode);
          break;
        }
        case "{":
        case "}":
        case "[":
        case "]":
        case "EscapedChar":
          this.#masked.push([from, to]);
          break;
        case "Text":
        case "Number":
        case "MathOperator":
        case "Punctuation":
          if (mode === "math")
            this.mathTokens.push({ node, text: this.text.slice(from, to) });
          else if (mode !== "text") this.#masked.push([from, to]);
          break;
        default:
          this.#visit(node, mode);
      }
    }
  }

  /** The `{…}` and `[…]` groups right after a node, on its line or the next. */
  #args(node: SyntaxNode): SyntaxNode[] {
    const args: SyntaxNode[] = [];
    let end = node.to;
    for (let next = node.nextSibling; next; next = next.nextSibling) {
      if (next.name !== "BracedGroup" && next.name !== "OptionalArgument")
        break;
      if (!ARGUMENT_GAP.test(this.text.slice(end, next.from))) break;
      args.push(next);
      end = next.to;
    }
    return args;
  }

  #mask(): string {
    const ranges = this.#masked.sort((a, b) => a[0] - b[0]);
    let out = "";
    let at = 0;
    for (const [from, to] of ranges) {
      if (to <= at) continue;
      const start = Math.max(from, at);
      out += this.text.slice(at, start);
      out += this.text.slice(start, to).replaceAll(/[^\r\n]/g, MASK);
      at = to;
    }
    return out + this.text.slice(at);
  }
}

/** A letter or digit in any script. */
export const WORD = /[\p{L}\p{N}]/u;
