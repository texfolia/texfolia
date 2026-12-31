import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import {
  createElement,
  Fragment,
  memo,
  type ReactNode,
  useEffect,
  useMemo,
  useState,
} from "react";

import { Button } from "#components/ui/button.tsx";
import { Icon } from "#components/ui/icon.tsx";
import {
  getLoadedMathRenderer,
  loadMathRenderer,
  renderMathWithKatex,
} from "#lib/editor/math/renderer.ts";
import {
  formulaOf,
  parseReply,
  type ReplyNode,
  webAddress,
} from "#lib/projects/agent-markdown.ts";

import styles from "./agent-markdown.module.css";

/** Memoized, so that a streaming part does not parse the ones before it. */
export const AgentMarkdown = memo(function AgentMarkdown({
  text,
}: {
  text: string;
}) {
  return (
    <div className={styles.markdown}>{render(parseReply(text), text)}</div>
  );
});

/** Syntax that shows only through what it does to the text around it. */
const marks = new Set([
  "CodeMark",
  "EmphasisMark",
  "HeaderMark",
  "LinkMark",
  "ListMark",
  "QuoteMark",
  "StrikethroughMark",
]);

const elements: Record<string, string> = {
  Blockquote: "blockquote",
  BulletList: "ul",
  Emphasis: "em",
  ListItem: "li",
  Paragraph: "p",
  Strikethrough: "s",
  StrongEmphasis: "strong",
};

const entities: Record<string, string> = {
  "&amp;": "&",
  "&gt;": ">",
  "&lt;": "<",
  "&nbsp;": "\u00a0",
  "&quot;": '"',
};

function childrenOf(node: ReplyNode) {
  const children: ReplyNode[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling)
    children.push(child);
  return children;
}

/** What is inside a node: the nodes it holds, and the text between them. */
function render(
  node: ReplyNode,
  source: string,
  from = node.from,
  to = node.to,
) {
  const parts: ReactNode[] = [];
  let at = from;
  for (const child of childrenOf(node)) {
    if (child.from < from || child.to > to) continue;
    parts.push(
      source.slice(at, child.from),
      <Fragment key={child.from}>{renderNode(child, source)}</Fragment>,
    );
    at = child.to;
  }
  parts.push(source.slice(at, to));
  return parts;
}

function renderNode(node: ReplyNode, source: string): ReactNode {
  const { name } = node;
  if (marks.has(name)) return null;
  if (elements[name])
    return createElement(elements[name], null, render(node, source));
  const text = source.slice(node.from, node.to);
  const heading = /^(?:ATX|Setext)Heading(\d)$/.exec(name)?.[1];
  if (heading)
    // The panel's own title is a third-level heading.
    return createElement(
      `h${Math.min(6, Number(heading) + 3)}`,
      null,
      render(node, source),
    );
  switch (name) {
    case "OrderedList":
      return <ol start={parseInt(text)}>{render(node, source)}</ol>;
    case "TaskMarker":
      return (
        <input
          type="checkbox"
          disabled
          checked={text !== "[ ]"}
          aria-label={text === "[ ]" ? "To do" : "Done"}
        />
      );
    case "HorizontalRule":
      return <hr />;
    case "HardBreak":
      return <br />;
    case "Escape":
      return text.slice(1);
    case "Entity":
      return entities[text] ?? text;
    case "InlineCode":
      return <code>{text.replace(/^(`+)([^]*)\1$/, "$2").trim()}</code>;
    case "FencedCode":
    case "CodeBlock":
      return (
        <CodeBlock
          code={node
            .getChildren("CodeText")
            .map((line) => source.slice(line.from, line.to))
            .join("")}
        />
      );
    case "Table":
      return <Table node={node} source={source} />;
    case "InlineMath":
      return <Formula source={text} />;
    case "BlockMath":
      return (
        <Formula
          source={node
            .getChildren("MathText")
            .map((line) => source.slice(line.from, line.to))
            .join("\n")}
        />
      );
    case "Link":
    case "Image":
      return <WebLink node={node} source={source} />;
    case "Autolink":
    case "Task":
      return render(node, source);
    case "LinkReference":
      return <p>{render(node, source)}</p>;
    case "URL": {
      const address = webAddress(text);
      return address ? <Anchor href={address}>{address}</Anchor> : text;
    }
    default:
      // HTML, and whatever else has no meaning here, shows as it was written.
      return text;
  }
}

function Anchor({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

/** An image is a link too, since loading it would tell its site who reads. */
function WebLink({ node, source }: { node: ReplyNode; source: string }) {
  const url = node.getChild("URL");
  const address = url && webAddress(source.slice(url.from, url.to));
  const [open, close] = node.getChildren("LinkMark");
  // Brackets without an address, such as a citation, are only text.
  if (!address || !open || !close) return source.slice(node.from, node.to);
  return (
    <Anchor href={address}>{render(node, source, open.to, close.from)}</Anchor>
  );
}

function Table({ node, source }: { node: ReplyNode; source: string }) {
  const rule = node.getChild("TableDelimiter");
  const columns = (rule ? source.slice(rule.from, rule.to) : "")
    .replace(/^\s*\||\|\s*$/g, "")
    .split("|")
    .map((column) => {
      const [, start, end] = /^\s*(:?)-+(:?)\s*$/.exec(column) ?? [];
      return end ? (start ? "center" : "right") : "left";
    });
  const row = (cells: ReplyNode, Cell: "th" | "td") => {
    // An empty cell has no node, so the bars between cells are what counts.
    const found: ReplyNode[] = [];
    let index = 0;
    for (const child of childrenOf(cells))
      if (child.name === "TableCell") found[index] = child;
      else if (child.from > cells.from) index++;
    return (
      <tr key={cells.from}>
        {columns.map((textAlign, column) => {
          const cell = found[column];
          return (
            <Cell key={column} style={{ textAlign }}>
              {cell && render(cell, source)}
            </Cell>
          );
        })}
      </tr>
    );
  };
  const header = node.getChild("TableHeader");
  return (
    <div className={styles.scroll}>
      <table>
        <thead>{header && row(header, "th")}</thead>
        <tbody>
          {node.getChildren("TableRow").map((cells) => row(cells, "td"))}
        </tbody>
      </table>
    </div>
  );
}

function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const reset = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(reset);
  }, [copied]);
  return (
    <div className={styles.code}>
      <pre>
        <code>{code}</code>
      </pre>
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        className={styles.copy}
        aria-label={copied ? "Copied" : "Copy code"}
        onClick={() =>
          void navigator.clipboard.writeText(code).then(
            () => setCopied(true),
            () => {},
          )
        }
      >
        {copied ? <Icon icon={Tick02Icon} /> : <Icon icon={Copy01Icon} />}
      </Button>
    </div>
  );
}

/** Math as it was written until KaTeX has loaded, and where it cannot help. */
function Formula({ source }: { source: string }) {
  const [katex, setKatex] = useState(getLoadedMathRenderer);
  const formula = useMemo(() => formulaOf(source), [source]);
  const typeset = formula !== null;
  useEffect(() => {
    if (!typeset || katex) return;
    let current = true;
    loadMathRenderer().then(
      (loaded) => {
        if (current) setKatex(loaded);
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, [typeset, katex]);
  const result = useMemo(
    () => katex && formula && renderMathWithKatex(katex, formula),
    [katex, formula],
  );
  if (!result?.ok) return <code>{source}</code>;
  return (
    <span
      className={formula?.displayMode ? styles.scroll : undefined}
      // KaTeX runs with trust: false and produces sanitized HTML + MathML.
      dangerouslySetInnerHTML={{ __html: result.html }}
    />
  );
}
