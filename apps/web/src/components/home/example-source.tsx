import { FileCode2, FileText } from "@lucide/solid";
import { Button } from "@ui-sdk/solid/button";
import {
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
  TabsTabIcon,
} from "@ui-sdk/solid/tabs";
import { For, Show } from "solid-js";

import ws from "./workspace-showcase.module.css";

export type SyncAnchor = "equation" | "lemma" | "figure";
export type HeroStage = "request" | "propose" | "accept" | "updated";

type SourceLine =
  | string
  | {
      text: string;
      anchor?: SyncAnchor;
      replacement?: string;
      review?: boolean;
    };
const files: { path: string; icon: typeof FileCode2; lines: SourceLine[] }[] = [
  {
    path: "main.tex",
    icon: FileCode2,
    lines: [
      "\\documentclass[11pt]{article}",
      "\\usepackage{amsmath,amsthm,pgfplots}",
      "\\begin{document}",
      "% Revision: add ±Ae^(-γt) bounds",
      "\\section{Free vibration}",
      "For an underdamped mode ($0 < \\gamma < \\omega_0$),",
      "the displacement decays exponentially in time:",
      "\\begin{equation}",
      {
        text: "  x(t) = A e^{-\\gamma t} \\cos(\\omega t)",
        anchor: "equation",
      },
      "\\end{equation}",
      { text: "\\input{sections/proofs.tex}", anchor: "lemma" },
      "\\begin{figure}[t]",
      "  \\centering",
      { text: "  \\input{figures/wave.tex}", anchor: "figure", review: true },
      {
        text: "  % decay envelope",
        anchor: "figure",
        replacement: "  \\input{figures/envelope.tex}",
      },
      {
        text: "  \\caption{Displacement over time.}",
        replacement: "  \\caption{Displacement and spectral decay bounds.}",
      },
      "\\end{figure}",
      "\\end{document}",
    ],
  },
  {
    path: "sections/proofs.tex",
    icon: FileCode2,
    lines: [
      "\\begin{lemma}[Exponential bound]",
      "  For every $t \\ge 0$ and damping constant $\\gamma > 0$,",
      "  |x(t)| \\le A e^{-\\gamma t}.",
      "\\end{lemma}",
      "",
      "\\begin{proof}",
      "  Because |\\cos(\\omega t)| \\le 1, the bound follows",
      "  directly from the energy functional in \\cite{evans2022}.",
      "\\end{proof}",
    ],
  },
  {
    path: "refs.bib",
    icon: FileText,
    lines: [
      "@book{evans2022,",
      "  author = {Lawrence C. Evans},",
      "  title  = {Partial Differential Equations},",
      "  year   = {2022}",
      "}",
      "",
      "@article{trefethen2020,",
      "  author = {Lloyd N. Trefethen},",
      "  title  = {Spectra and Pseudospectra},",
      "  year   = {2020}",
      "}",
    ],
  },
];

function highlight(line: string) {
  return line
    .split(
      /(%.*|\\[a-z]+|@\w+|\$[^$]+\$|x\(t\) = .*|\|.*?\\le [^.]+|(?<== )\{[^{}]+\})/g,
    )
    .map((part, i) => {
      if (i % 2 === 0) return part;
      const style = part.startsWith("%")
        ? "text-(--ws-comment) italic"
        : part.startsWith("{")
          ? "text-(--ws-str)"
          : /^\\(section|caption|centering|cite)$/.test(part)
            ? "text-(--ws-cmd)"
            : /^[\\@]/.test(part)
              ? "text-(--ws-kw) font-medium"
              : "text-(--ws-math)";
      return <span class={style}>{part}</span>;
    });
}

export function ExampleSource(props: {
  file: string;
  select: (path: string) => void;
  stage: HeroStage;
  syncAnchor: SyncAnchor;
  onSync: (anchor: SyncAnchor) => void;
}) {
  const changed = () => props.stage !== "request";
  const accepted = () => props.stage === "accept" || props.stage === "updated";
  return (
    <Tabs
      value={props.file}
      onValueChange={(value) => {
        if (value) props.select(value);
      }}
      class={[ws.pane, ws.paneBorderStart, ws.sourcePane]}
    >
      <TabsList
        aria-label="Open files"
        class="flex h-8.5 shrink-0 items-center overflow-x-auto border-b border-(--ws-hairline) bg-(--ws-chrome) select-none"
      >
        <For each={files}>
          {(file) => (
            <TabsTab value={file.path} class={ws.docTab}>
              <TabsTabIcon>
                <file.icon aria-hidden="true" />
              </TabsTabIcon>
              <span>{file.path.split("/").at(-1)}</span>
              <Show when={file.path === "main.tex"}>
                <span
                  class={ws.modifiedDot}
                  data-visible={changed() ? "true" : undefined}
                  data-accepted={accepted() ? "true" : undefined}
                  aria-hidden="true"
                />
              </Show>
            </TabsTab>
          )}
        </For>
      </TabsList>
      <For each={files}>
        {(file) => (
          <TabsPanel
            value={file.path}
            class="flex min-h-0 min-w-0 flex-1 flex-col"
          >
            <div
              class="min-w-0 flex-1 overflow-x-auto bg-(--ws-editor) py-3.5 font-mono text-[11.5px] leading-[1.78]"
              translate="no"
            >
              <ol class={ws.codeList} aria-label={`${file.path} source`}>
                {file.lines.map((line) => {
                  const {
                    text: source,
                    anchor,
                    replacement,
                    review,
                  }: Exclude<SourceLine, string> = typeof line === "string"
                    ? { text: line }
                    : line;
                  const text = () =>
                    highlight(changed() && replacement ? replacement : source);
                  const sync = () =>
                    replacement && !changed() ? undefined : anchor;
                  const changeClass = () =>
                    replacement && changed()
                      ? accepted()
                        ? ws.codeLineAdded
                        : ws.codeLineProposed
                      : undefined;
                  return (
                    <li
                      class={[
                        ws.codeLine,
                        changeClass(),
                        review && !changed() ? ws.codeLineReview : undefined,
                        sync() === props.syncAnchor && !(review && changed())
                          ? ws.codeLineSynced
                          : undefined,
                      ]}
                    >
                      <Show when={sync()} fallback={text()}>
                        {(target) => (
                          <Button
                            class={ws.codeLineBtn}
                            onClick={() => props.onSync(target())}
                          >
                            {text()}
                            <Show when={review && !changed()}>
                              <span class={ws.cursorCaret} aria-hidden="true" />
                            </Show>
                            <Show when={replacement}>
                              <span
                                class={
                                  accepted() ? ws.diffTagAccepted : ws.diffTag
                                }
                              >
                                {accepted() ? "accepted" : "proposed"}
                              </span>
                            </Show>
                          </Button>
                        )}
                      </Show>
                    </li>
                  );
                })}
              </ol>
            </div>
          </TabsPanel>
        )}
      </For>
    </Tabs>
  );
}
