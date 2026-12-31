import { isLatexFilename } from "@texfolia/codemirror-lang-latex";
import { CONFIG_FILENAME } from "@texfolia/latex";

import { imageType } from "#lib/source-files.ts";

export function fileProfile(path: string) {
  const latex = isLatexFilename(path);
  const markdown = /\.(?:md|markdown)$/i.test(path);
  const toml = /\.toml$/i.test(path);
  const json = /\.json$/i.test(path);
  const bibliography = /\.(?:bib|bst)$/i.test(path);
  const language = latex
    ? "latex"
    : markdown
      ? "markdown"
      : toml
        ? "toml"
        : json
          ? "json"
          : bibliography
            ? "bibtex"
            : "text";
  const preview = markdown
    ? "markdown"
    : /\.pdf$/i.test(path)
      ? "pdf"
      : imageType(path)
        ? "image"
        : language !== "text" ||
            /\.(?:log|txt|aux|toc|lof|lot|out|bbl|bcf|blg|fls|fdb_latexmk|nav|snm|run\.xml)$/i.test(
              path,
            )
          ? "text"
          : "download";
  return {
    language,
    preview,
    latex,
    markdown,
    spelling: /\.(?:tex|ltx)$/i.test(path),
    analyze: latex || /\.bib$/i.test(path),
    completion: latex || markdown || json || path === CONFIG_FILENAME,
  } as const;
}

export type FileProfile = ReturnType<typeof fileProfile>;
