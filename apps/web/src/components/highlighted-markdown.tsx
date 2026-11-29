import { createHighlighter } from "@tanstack/highlight/core";
import { css } from "@tanstack/highlight/languages/css";
import { diff } from "@tanstack/highlight/languages/diff";
import { html } from "@tanstack/highlight/languages/html";
import { js } from "@tanstack/highlight/languages/js";
import { json } from "@tanstack/highlight/languages/json";
import { jsx } from "@tanstack/highlight/languages/jsx";
import { latex } from "@tanstack/highlight/languages/latex";
import { markdown } from "@tanstack/highlight/languages/markdown";
import { python } from "@tanstack/highlight/languages/python";
import { shell } from "@tanstack/highlight/languages/shell";
import { sql } from "@tanstack/highlight/languages/sql";
import { ts } from "@tanstack/highlight/languages/ts";
import { tsx } from "@tanstack/highlight/languages/tsx";
import { yaml } from "@tanstack/highlight/languages/yaml";
import { createTanStackMarkdownHighlighter } from "@tanstack/highlight/markdown";
import { createThemeCss } from "@tanstack/highlight/theme";
import { githubDarkTheme } from "@tanstack/highlight/themes/github-dark";
import { githubLightTheme } from "@tanstack/highlight/themes/github-light";
import { Markdown, type MarkdownProps } from "@tanstack/markdown/react";

const highlight = createTanStackMarkdownHighlighter(
  createHighlighter({
    languages: [
      css,
      diff,
      html,
      js,
      json,
      jsx,
      latex,
      markdown,
      python,
      shell,
      sql,
      ts,
      tsx,
      yaml,
    ],
  }),
);
const themeCss = `${createThemeCss({
  light: githubLightTheme,
  dark: githubDarkTheme,
  lineNumbersSelector: ".tm-code--line-numbers",
})}
[data-slot="code-block-content"][data-wrap] .th-line { width: auto; }`;

export function HighlightedMarkdown(props: Omit<MarkdownProps, "highlighter">) {
  return (
    <>
      <style href="texfolia-code-highlight" precedence="default">
        {themeCss}
      </style>
      <Markdown {...props} highlighter={highlight} />
    </>
  );
}
