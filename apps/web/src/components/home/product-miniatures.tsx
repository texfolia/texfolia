import {
  Check,
  FileCode2,
  GitBranch,
  GitCommitHorizontal,
  LoaderCircle,
  Plug,
  RotateCcw,
} from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import { Button as UiButton } from "@ui-sdk/solid/button";
import { Show, For } from "solid-js";

import { createMiniatureSequence } from "./miniature-motion";

import m from "./product-miniatures.module.css";

function PreviewHeader(props: {
  icon: typeof FileCode2;
  title: string;
  label: string;
  replay: () => void;
  children: JSX.Element;
}) {
  return (
    <div class="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-(--ws-hairline) bg-(--ws-chrome) px-3 text-(--ws-muted) select-none">
      <span class={m.headerTitle}>
        <props.icon aria-hidden="true" />
        <span class="truncate">{props.title}</span>
      </span>
      <div class="flex shrink-0 items-center gap-2">
        {props.children}
        <UiButton
          class={m.replayBtn}
          aria-label={props.label}
          onClick={props.replay}
        >
          <RotateCcw aria-hidden="true" />
        </UiButton>
      </div>
    </div>
  );
}
export function ReviewSuggestionMiniature() {
  const seq = createMiniatureSequence("open", [
    [1300, "accepting"],
    [420, "accepted"],
  ]);

  const accepted = () => seq.state() === "accepted";
  const accepting = () => seq.state() === "accepting";

  return (
    <div
      class={m.mini}
      ref={seq.bind}
      aria-label="Inline review suggestion preview"
    >
      <PreviewHeader
        icon={FileCode2}
        title="sections/results.tex"
        label="Replay review preview"
        replay={seq.replay}
      >
        <span class={[m.pill, accepted() ? m.pillOk : m.pillAmber]}>
          {accepted() ? "Accepted" : "Suggestion · L18"}
        </span>
      </PreviewHeader>

      <div class={m.body} translate="no">
        <div class={m.codeBox}>
          <div class={m.codeRow}>
            <span class={m.lineNum}>17</span>
            <span>
              <span class="font-medium text-(--ws-kw)">\centering</span>
            </span>
          </div>
          <div class={[m.codeRow, accepted() ? m.rowAccepted : undefined]}>
            <span class={m.lineNum}>18</span>
            <span>
              <span class="font-medium text-(--ws-kw)">\begin</span>
              {"{tabular}"}
              <Show
                when={accepted()}
                fallback={<span class={m.suggestUnderline}>{"{lcc}"}</span>}
              >
                <span class="text-(--ws-math)">
                  {"{@{}l S[table-format=2.2] S[table-format=1.3]@{}}"}
                </span>
              </Show>
            </span>
          </div>
          <div class={m.codeRow}>
            <span class={m.lineNum}>19</span>
            <span class="text-(--ws-muted)">
              {"  Method & {PSNR} & {Time (s)} \\\\"}
            </span>
          </div>
        </div>

        <div
          class={m.reviewBox}
          data-accepted={accepted() ? "true" : undefined}
        >
          <div class="flex items-center justify-between gap-2 text-[11px]">
            <span class="inline-flex items-center gap-1.5 font-medium">
              <span
                class="inline-grid size-4.5 shrink-0 place-items-center rounded-full text-[8.5px] font-semibold text-(--ws-editor)"
                style={{ background: "#b0b6c2" }}
                aria-hidden="true"
              >
                KR
              </span>
              <span>Kai Rivera</span>
              <span class="text-muted-foreground font-normal">
                suggested a change
              </span>
            </span>
            <Show
              when={!accepted()}
              fallback={
                <span class={[m.pill, m.pillOk]}>
                  <Check class="size-2.5" aria-hidden="true" />
                  <span>0 warnings</span>
                </span>
              }
            >
              <span
                class={m.actionBtn}
                data-pressing={accepting() ? "true" : undefined}
              >
                <Check aria-hidden="true" />
                <span>Accept</span>
              </span>
            </Show>
          </div>

          <Show when={!accepted()}>
            <div class="grid gap-1 rounded-md border border-(--ws-hairline) bg-(--ws-editor) px-2 py-1.5 font-mono text-[10.5px] leading-snug">
              <div class="text-(--ws-deletion)">- \begin{"{tabular}{lcc}"}</div>
              <div class="text-(--ws-addition)">
                + \begin
                {"{tabular}{@{}l S[table-format=2.2] S[table-format=1.3]@{}}"}
              </div>
            </div>
          </Show>
        </div>
      </div>
    </div>
  );
}

export function McpAgentMiniature() {
  const seq = createMiniatureSequence("connected", [
    [1100, "patching"],
    [1200, "verified"],
  ]);

  const stepIdx = () =>
    seq.state() === "connected" ? 0 : seq.state() === "patching" ? 1 : 2;

  return (
    <div
      class={m.mini}
      ref={seq.bind}
      aria-label="MCP agent connection preview"
    >
      <PreviewHeader
        icon={Plug}
        title="texfolia.com/mcp"
        label="Replay MCP preview"
        replay={seq.replay}
      >
        <span class={[m.pill, m.pillOk]}>OAuth 2.1</span>
      </PreviewHeader>

      <div class={m.body} translate="no">
        <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-(--ws-hairline) bg-(--ws-panel) px-2.5 py-2 text-[11px]">
          <span class="inline-flex items-center gap-1.5 font-medium text-(--ws-ink)">
            <span
              class="inline-block size-1.5 rounded-full bg-(--ws-green)"
              aria-hidden="true"
            />
            <span>Claude · Cursor · Codex</span>
          </span>
          <span class={m.pill}>projects:write</span>
        </div>

        <div class="grid gap-2">
          <For
            each={[
              'read_file("sections/methods.tex")',
              'apply_patch("sections/methods.tex")',
              'compile_project("pdflatex")',
            ]}
          >
            {(command, index) => {
              const active = () => stepIdx() >= index();
              return (
                <div
                  class={m.mcpRow}
                  data-active={active() ? "true" : undefined}
                  data-visible={active() ? "true" : "false"}
                >
                  <span class="inline-flex min-w-0 items-center gap-1.5">
                    <Show when={active()}>
                      <Check aria-hidden="true" />
                    </Show>
                    <span class="truncate">{command}</span>
                  </span>
                  <span
                    class="shrink-0"
                    style={{ color: index() ? "var(--ws-green)" : undefined }}
                  >
                    {index() === 0
                      ? "142 lines"
                      : index() === 1
                        ? "+6 −2"
                        : active()
                          ? "200 · 0 err"
                          : "queued"}
                  </span>
                </div>
              );
            }}
          </For>
        </div>
      </div>
    </div>
  );
}

export function LiveCoeditMiniature() {
  const seq = createMiniatureSequence("idle", [
    [1050, "typing"],
    [1150, "synced"],
  ]);

  const typed = () => seq.state() !== "idle";
  const synced = () => seq.state() === "synced";

  return (
    <div
      class={m.mini}
      ref={seq.bind}
      aria-label="Live co-editing and SyncTeX preview"
    >
      <PreviewHeader
        icon={FileCode2}
        title="sections/proofs.tex"
        label="Replay co-editing preview"
        replay={seq.replay}
      >
        <span class={[m.pill, synced() ? m.pillOk : undefined]}>
          {synced() ? "SyncTeX · L3" : "2 live"}
        </span>
      </PreviewHeader>

      <div class={[m.body, m.coeditSplit]} translate="no">
        <div class={m.codeBox}>
          <div class={m.codeRow}>
            <span class={m.lineNum}>1</span>
            <span>
              <span class="font-medium text-(--ws-kw)">\begin</span>
              {"{lemma}"}
            </span>
          </div>
          <div class={m.codeRow}>
            <span class={m.lineNum}>2</span>
            <span>
              {"  For "}
              <span class="text-(--ws-math)">$t \ge 0$</span>
              <span
                class={m.cursor}
                data-name="Maya"
                style={{ "--cursor-color": "var(--ws-author)" }}
                aria-hidden="true"
              />
            </span>
          </div>
          <div class={[m.codeRow, synced() ? m.rowSynced : undefined]}>
            <span class={m.lineNum}>3</span>
            <span>
              {"  "}
              <span class="text-(--ws-math)">{"|x(t)| \\le A"}</span>
              <Show when={typed()}>
                <span class={m.insertedSpan}>{" e^{-\\gamma t}"}</span>
              </Show>
              <span
                class={m.cursor}
                data-name="Alex"
                style={{ "--cursor-color": "var(--ws-author-2)" }}
                aria-hidden="true"
              />
            </span>
          </div>
          <div class={m.codeRow}>
            <span class={m.lineNum}>4</span>
            <span>
              <span class="font-medium text-(--ws-kw)">\end</span>
              {"{lemma}"}
            </span>
          </div>
        </div>

        <div class={m.miniPaper} aria-label="Typeset lemma preview">
          <div class="mb-1.5 flex items-center justify-between font-sans text-[9.5px] font-medium text-(--ws-paper-muted)">
            <span>main.pdf</span>
            <span>p. 1</span>
          </div>
          <div
            class={m.miniPaperBlock}
            data-synced={synced() ? "true" : undefined}
          >
            <strong>Lemma 1.1.</strong> For every <i>t ≥ 0</i>, |<i>x</i>(
            <i>t</i>)| ≤ <i>A</i>
            <Show when={typed()}>
              <span>
                <i>e</i>
                <sup>−γt</sup>
              </span>
            </Show>
            .
          </div>
        </div>
      </div>
    </div>
  );
}

export function GitSyncMiniature() {
  const seq = createMiniatureSequence("dirty", [
    [1200, "pushing"],
    [950, "synced"],
  ]);

  const pushing = () => seq.state() === "pushing";
  const synced = () => seq.state() === "synced";

  return (
    <div
      class={m.mini}
      ref={seq.bind}
      aria-label="GitHub and GitLab sync preview"
    >
      <PreviewHeader
        icon={GitBranch}
        title="revisions/camera-ready"
        label="Replay Git sync preview"
        replay={seq.replay}
      >
        <span class={[m.pill, synced() ? m.pillOk : undefined]}>
          {synced() ? "Synced" : pushing() ? "Pushing…" : "2 changes"}
        </span>
      </PreviewHeader>

      <div class={m.body} translate="no">
        <div class="grid gap-1.5">
          <div class={m.gitFile} data-clean={synced() ? "true" : undefined}>
            <span class="truncate">main.tex</span>
            <span class="font-semibold text-(--ws-amber)">
              {synced() ? "✓" : "M"}
            </span>
          </div>
          <div class={m.gitFile} data-clean={synced() ? "true" : undefined}>
            <span class="truncate">figures/envelope.tex</span>
            <span class="font-semibold text-(--ws-green)">
              {synced() ? "✓" : "A"}
            </span>
          </div>
        </div>

        <div class={m.gitCommitBar} data-synced={synced() ? "true" : undefined}>
          <span class="inline-flex min-w-0 items-center gap-1.5">
            <GitCommitHorizontal
              class="text-muted-foreground size-3.5 shrink-0"
              aria-hidden="true"
            />
            <span class="truncate font-mono text-[10.5px] text-(--ws-muted)">
              {synced()
                ? "a4f92c1 · origin/revisions/camera-ready"
                : "Add decay envelope to Fig. 1"}
            </span>
          </span>
          <Show
            when={synced()}
            fallback={
              <span class={[m.pill, pushing() ? m.pillAmber : undefined]}>
                <Show when={pushing()}>
                  <LoaderCircle
                    class="size-2.5 motion-safe:animate-spin"
                    aria-hidden="true"
                  />
                </Show>
                <span>{pushing() ? "Pushing" : "Commit & push"}</span>
              </span>
            }
          >
            <span class={[m.pill, m.pillOk]}>
              <Check class="size-2.5" aria-hidden="true" />
              <span>Up to date</span>
            </span>
          </Show>
        </div>
      </div>
    </div>
  );
}
