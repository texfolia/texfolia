import { createHighlighter } from "@tanstack/highlight/core";
import { c } from "@tanstack/highlight/languages/c";
import { cpp } from "@tanstack/highlight/languages/cpp";
import { css } from "@tanstack/highlight/languages/css";
import { diff } from "@tanstack/highlight/languages/diff";
import { go } from "@tanstack/highlight/languages/go";
import { html } from "@tanstack/highlight/languages/html";
import { js } from "@tanstack/highlight/languages/js";
import { json } from "@tanstack/highlight/languages/json";
import { julia } from "@tanstack/highlight/languages/julia";
import { latex } from "@tanstack/highlight/languages/latex";
import { lua } from "@tanstack/highlight/languages/lua";
import { markdown } from "@tanstack/highlight/languages/markdown";
import { matlab } from "@tanstack/highlight/languages/matlab";
import { mermaid } from "@tanstack/highlight/languages/mermaid";
import { plaintext } from "@tanstack/highlight/languages/plaintext";
import { python } from "@tanstack/highlight/languages/python";
import { r } from "@tanstack/highlight/languages/r";
import { rust } from "@tanstack/highlight/languages/rust";
import { shell } from "@tanstack/highlight/languages/shell";
import { sql } from "@tanstack/highlight/languages/sql";
import { toml } from "@tanstack/highlight/languages/toml";
import { ts } from "@tanstack/highlight/languages/ts";
import { tsx } from "@tanstack/highlight/languages/tsx";
import { yaml } from "@tanstack/highlight/languages/yaml";
import { createTanStackMarkdownHighlighter } from "@tanstack/highlight/markdown";
import { renderHtml } from "@tanstack/markdown/html";

const highlighter = createHighlighter({
  languages: [
    c,
    cpp,
    css,
    diff,
    go,
    html,
    js,
    json,
    julia,
    latex,
    lua,
    markdown,
    matlab,
    mermaid,
    plaintext,
    python,
    r,
    rust,
    shell,
    sql,
    toml,
    ts,
    tsx,
    yaml,
  ],
});

const highlightCode = createTanStackMarkdownHighlighter(highlighter);

/** Renders sanitized Markdown HTML with syntax-highlighted code blocks. */
export function renderMarkdown(source: string): string {
  return renderHtml(source, {
    allowHtml: false,
    highlighter: highlightCode,
  });
}
