import {
  Check,
  FileCode2,
  GitBranch,
  GitCommitHorizontal,
  LoaderCircle,
  Plug,
  RotateCcw,
} from "@lucide/solid";
import { Button as UiButton } from "@ui-sdk/solid/button";
import { Show } from "solid-js";

import { createMiniatureSequence } from "~/components/site/miniature-motion";

import m from "~/styles/product-miniatures.module.css";

type ReviewState = "open" | "accepting" | "accepted";
type McpState = "connected" | "patching" | "verified";
type CoeditState = "idle" | "typing" | "synced";
type GitState = "dirty" | "pushing" | "synced";

export function ReviewSuggestionMiniature() {
  const seq = createMiniatureSequence<ReviewState>({
    initial: "open",
    final: "accepted",
    beats: [
      { state: "accepting", delayMs: 1300 },
      { state: "accepted", delayMs: 420 },
    ],
  });

  const accepted = () => seq.state() === "accepted";
  const accepting = () => seq.state() === "accepting";

  return (
    <div
      class={m.mini}
      ref={(el) => seq.bind(el)}
      aria-label="Inline review suggestion preview"
    >
      <div class={m.header}>
        <span class={m.headerTitle}>
          <FileCode2 aria-hidden="true" />
          <span class="truncate">sections/results.tex</span>
        </span>
        <div class={m.headerMeta}>
          <span class={[m.pill, accepted() ? m.pillOk : m.pillAmber]}>
            {accepted() ? "Accepted" : "Suggestion · L18"}
          </span>
          <UiButton
            class={m.replayBtn}
            aria-label="Replay review preview"
            onClick={seq.replay}
          >
            <RotateCcw aria-hidden="true" />
          </UiButton>
        </div>
      </div>

      <div class={m.body} translate="no">
        <div class={m.codeBox}>
          <div class={m.codeRow}>
            <span class={m.lineNum}>17</span>
            <span>
              <span class={m.kw}>\centering</span>
            </span>
          </div>
          <div class={[m.codeRow, accepted() ? m.rowAccepted : undefined]}>
            <span class={m.lineNum}>18</span>
            <span>
              <span class={m.kw}>\begin</span>
              {"{tabular}"}
              <Show
                when={accepted()}
                fallback={<span class={m.suggestUnderline}>{"{lcc}"}</span>}
              >
                <span class={m.math}>
                  {"{@{}l S[table-format=2.2] S[table-format=1.3]@{}}"}
                </span>
              </Show>
            </span>
          </div>
          <div class={m.codeRow}>
            <span class={m.lineNum}>19</span>
            <span class={m.mutedCode}>
              {"  Method & {PSNR} & {Time (s)} \\\\"}
            </span>
          </div>
        </div>

        <div
          class={m.reviewBox}
          data-accepted={accepted() ? "true" : undefined}
        >
          <div class={m.reviewTop}>
            <span class="inline-flex items-center gap-1.5 font-medium">
              <span
                class={m.avatar}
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
            <div class={m.diffStack}>
              <div class={m.diffDel}>- \begin{"{tabular}{lcc}"}</div>
              <div class={m.diffAdd}>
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
  const seq = createMiniatureSequence<McpState>({
    initial: "connected",
    final: "verified",
    beats: [
      { state: "patching", delayMs: 1100 },
      { state: "verified", delayMs: 1200 },
    ],
  });

  const stepIdx = () =>
    seq.state() === "connected" ? 0 : seq.state() === "patching" ? 1 : 2;

  return (
    <div
      class={m.mini}
      ref={(el) => seq.bind(el)}
      aria-label="MCP agent connection preview"
    >
      <div class={m.header}>
        <span class={m.headerTitle}>
          <Plug aria-hidden="true" />
          <span class="truncate">texfolia.com/mcp</span>
        </span>
        <div class={m.headerMeta}>
          <span class={[m.pill, m.pillOk]}>OAuth 2.1</span>
          <UiButton
            class={m.replayBtn}
            aria-label="Replay MCP preview"
            onClick={seq.replay}
          >
            <RotateCcw aria-hidden="true" />
          </UiButton>
        </div>
      </div>

      <div class={m.body} translate="no">
        <div class={m.mcpSession}>
          <span class={m.mcpClient}>
            <span class={m.mcpDot} aria-hidden="true" />
            <span>Claude · Cursor · Codex</span>
          </span>
          <span class={m.pill}>projects:write</span>
        </div>

        <div class={m.mcpFlow}>
          <div class={m.mcpRow} data-active="true">
            <span class="inline-flex min-w-0 items-center gap-1.5">
              <Check aria-hidden="true" />
              <span class="truncate">read_file("sections/methods.tex")</span>
            </span>
            <span class="shrink-0">142 lines</span>
          </div>

          <div
            class={m.mcpRow}
            data-visible={stepIdx() >= 1 ? "true" : "false"}
            data-active={stepIdx() >= 1 ? "true" : undefined}
          >
            <span class="inline-flex min-w-0 items-center gap-1.5">
              <Show when={stepIdx() >= 1}>
                <Check aria-hidden="true" />
              </Show>
              <span class="truncate">apply_patch("sections/methods.tex")</span>
            </span>
            <span class="shrink-0" style={{ color: "var(--m-green)" }}>
              +6 −2
            </span>
          </div>

          <div
            class={m.mcpRow}
            data-visible={stepIdx() >= 2 ? "true" : "false"}
            data-active={stepIdx() >= 2 ? "true" : undefined}
          >
            <span class="inline-flex min-w-0 items-center gap-1.5">
              <Show when={stepIdx() >= 2}>
                <Check aria-hidden="true" />
              </Show>
              <span class="truncate">compile_project("pdflatex")</span>
            </span>
            <span class="shrink-0" style={{ color: "var(--m-green)" }}>
              {stepIdx() >= 2 ? "200 · 0 err" : "queued"}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LiveCoeditMiniature() {
  const seq = createMiniatureSequence<CoeditState>({
    initial: "idle",
    final: "synced",
    beats: [
      { state: "typing", delayMs: 1050 },
      { state: "synced", delayMs: 1150 },
    ],
  });

  const typed = () => seq.state() !== "idle";
  const synced = () => seq.state() === "synced";

  return (
    <div
      class={m.mini}
      ref={(el) => seq.bind(el)}
      aria-label="Live co-editing and SyncTeX preview"
    >
      <div class={m.header}>
        <span class={m.headerTitle}>
          <FileCode2 aria-hidden="true" />
          <span class="truncate">sections/proofs.tex</span>
        </span>
        <div class={m.headerMeta}>
          <span class={[m.pill, synced() ? m.pillOk : undefined]}>
            {synced() ? "SyncTeX · L3" : "2 live"}
          </span>
          <UiButton
            class={m.replayBtn}
            aria-label="Replay co-editing preview"
            onClick={seq.replay}
          >
            <RotateCcw aria-hidden="true" />
          </UiButton>
        </div>
      </div>

      <div class={[m.body, m.coeditSplit]} translate="no">
        <div class={m.codeBox}>
          <div class={m.codeRow}>
            <span class={m.lineNum}>1</span>
            <span>
              <span class={m.kw}>\begin</span>
              {"{lemma}"}
            </span>
          </div>
          <div class={m.codeRow}>
            <span class={m.lineNum}>2</span>
            <span>
              {"  For "}
              <span class={m.math}>$t \ge 0$</span>
              <span
                class={m.cursor}
                data-name="Maya"
                style={{ "--cursor-color": "var(--m-maya)" }}
                aria-hidden="true"
              />
            </span>
          </div>
          <div class={[m.codeRow, synced() ? m.rowSynced : undefined]}>
            <span class={m.lineNum}>3</span>
            <span>
              {"  "}
              <span class={m.math}>{"|x(t)| \\le A"}</span>
              <Show when={typed()}>
                <span class={m.insertedSpan}>{" e^{-\\gamma t}"}</span>
              </Show>
              <span
                class={m.cursor}
                data-name="Alex"
                style={{ "--cursor-color": "var(--m-alex)" }}
                aria-hidden="true"
              />
            </span>
          </div>
          <div class={m.codeRow}>
            <span class={m.lineNum}>4</span>
            <span>
              <span class={m.kw}>\end</span>
              {"{lemma}"}
            </span>
          </div>
        </div>

        <div class={m.miniPaper} aria-label="Typeset lemma preview">
          <div class={m.miniPaperMeta}>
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
  const seq = createMiniatureSequence<GitState>({
    initial: "dirty",
    final: "synced",
    beats: [
      { state: "pushing", delayMs: 1200 },
      { state: "synced", delayMs: 950 },
    ],
  });

  const pushing = () => seq.state() === "pushing";
  const synced = () => seq.state() === "synced";

  return (
    <div
      class={m.mini}
      ref={(el) => seq.bind(el)}
      aria-label="GitHub and GitLab sync preview"
    >
      <div class={m.header}>
        <span class={m.headerTitle}>
          <GitBranch aria-hidden="true" />
          <span class="truncate">revisions/camera-ready</span>
        </span>
        <div class={m.headerMeta}>
          <span class={[m.pill, synced() ? m.pillOk : undefined]}>
            {synced() ? "Synced" : pushing() ? "Pushing…" : "2 changes"}
          </span>
          <UiButton
            class={m.replayBtn}
            aria-label="Replay Git sync preview"
            onClick={seq.replay}
          >
            <RotateCcw aria-hidden="true" />
          </UiButton>
        </div>
      </div>

      <div class={m.body} translate="no">
        <div class={m.gitList}>
          <div class={m.gitFile} data-clean={synced() ? "true" : undefined}>
            <span class="truncate">main.tex</span>
            <span class={m.gitM}>{synced() ? "✓" : "M"}</span>
          </div>
          <div class={m.gitFile} data-clean={synced() ? "true" : undefined}>
            <span class="truncate">figures/envelope.tex</span>
            <span class={m.gitA}>{synced() ? "✓" : "A"}</span>
          </div>
        </div>

        <div class={m.gitCommitBar} data-synced={synced() ? "true" : undefined}>
          <span class="inline-flex min-w-0 items-center gap-1.5">
            <GitCommitHorizontal
              class="text-muted-foreground size-3.5 shrink-0"
              aria-hidden="true"
            />
            <span class={m.gitMsg}>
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
