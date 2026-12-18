import {
  Bot,
  Check,
  ChevronDown,
  CircleAlert,
  CircleX,
  FileText,
  GitBranch,
  LoaderCircle,
  MessageSquare,
  RotateCcw,
} from "@lucide/solid";
import { Button as UiButton } from "@ui-sdk/solid/button";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";

import {
  ExampleSource,
  type SyncAnchor,
  type HeroStage,
} from "./example-source";
import { createMiniatureSequence } from "./miniature-motion";
import { TypesetPdf } from "./typeset-pdf";

import ws from "./workspace-showcase.module.css";

type MobilePane = "agent" | "source" | "pdf";

const heroSteps: readonly {
  readonly id: HeroStage;
  readonly label: string;
  readonly mobilePane: MobilePane;
}[] = [
  { id: "request", label: "Request", mobilePane: "agent" },
  { id: "propose", label: "Propose", mobilePane: "source" },
  { id: "accept", label: "Accept", mobilePane: "agent" },
  { id: "updated", label: "PDF updated", mobilePane: "pdf" },
];

const syncLines: Record<SyncAnchor, string> = {
  equation: "main.tex:9",
  lemma: "main.tex:11",
  figure: "main.tex:14",
};

export function WorkspaceShowcase() {
  const sequence = createMiniatureSequence("request", [
    [1150, "propose"],
    [2100, "accept"],
    [950, "updated"],
  ]);

  const [activeFile, setActiveFile] = createSignal<string>("main.tex");
  const [syncAnchor, setSyncAnchor] = createSignal<SyncAnchor>("figure");
  const [manualMobilePane, setManualMobilePane] = createSignal<
    MobilePane | undefined
  >(undefined);

  const stage = sequence.state;
  const stageIdx = () => heroSteps.findIndex((step) => step.id === stage());
  const hasProposal = () => stageIdx() >= 1;
  const isAccepted = () => stageIdx() >= 2;
  const isCompiling = () => stage() === "accept";
  const isPdfUpdated = () => stage() === "updated";

  const mobilePane = createMemo<MobilePane>(() => {
    const manual = manualMobilePane();
    if (manual) return manual;
    const matched = heroSteps.find((item) => item.id === stage());
    return matched?.mobilePane ?? "pdf";
  });

  let manualAcceptTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(manualAcceptTimer));

  function handleAcceptClick() {
    clearTimeout(manualAcceptTimer);
    setActiveFile("main.tex");
    setSyncAnchor("figure");
    sequence.jumpTo("accept");
    manualAcceptTimer = setTimeout(() => {
      sequence.jumpTo("updated");
    }, 650);
  }

  function handleReplay() {
    clearTimeout(manualAcceptTimer);
    setActiveFile("main.tex");
    setSyncAnchor("figure");
    setManualMobilePane(undefined);
    sequence.replay();
  }

  function handleJump(next: HeroStage) {
    clearTimeout(manualAcceptTimer);
    setActiveFile("main.tex");
    setSyncAnchor("figure");
    sequence.jumpTo(next);
  }

  function jumpSync(anchor: SyncAnchor) {
    setSyncAnchor(anchor);
    setActiveFile("main.tex");
  }

  return (
    <section
      id="workspace"
      class={ws.stage}
      aria-label="Texfolia workspace workflow preview"
    >
      <div class={ws.window} data-mobile-pane={mobilePane()}>
        <div class="flex h-10 items-center justify-between gap-2 border-b border-(--ws-hairline) bg-(--ws-chrome) px-3 select-none">
          <div class="flex min-w-0 items-center gap-1.5">
            <span class={ws.crumbBtn}>
              <span>spectral-bounds</span>
              <ChevronDown aria-hidden="true" />
            </span>
            <span
              class="hidden text-xs text-(--ws-dim) sm:inline"
              aria-hidden="true"
            >
              /
            </span>
            <span class={ws.crumbMuted}>
              <GitBranch aria-hidden="true" />
              <span>main</span>
            </span>
          </div>

          <div class="flex items-center gap-2">
            <div
              class="hidden items-center sm:flex"
              aria-label="Active collaborators"
            >
              <span class={ws.avatar} title="Maya Chen">
                MC
              </span>
              <span class={ws.avatar} title="Alex Park">
                AP
              </span>
              <span class={ws.avatar} title="Kai Rivera">
                KR
              </span>
            </div>
            <span
              class={ws.compilePill}
              data-state={
                isCompiling()
                  ? "compiling"
                  : isPdfUpdated()
                    ? "updated"
                    : "idle"
              }
              role="status"
              aria-live="polite"
            >
              <span
                class="inline-grid size-3 shrink-0 place-items-center"
                aria-hidden="true"
              >
                <Show
                  when={isCompiling()}
                  fallback={
                    <span
                      class={ws.statusOkDot}
                      data-busy={isCompiling() ? "true" : undefined}
                    />
                  }
                >
                  <LoaderCircle class="motion-safe:animate-spin" />
                </Show>
              </span>
              <span>
                {isCompiling()
                  ? "Compiling pdflatex…"
                  : isPdfUpdated()
                    ? "pdflatex · 0.9s"
                    : "pdflatex · ready"}
              </span>
            </span>
          </div>
        </div>

        <div class="flex items-center justify-center border-b border-(--ws-hairline) bg-(--ws-panel) px-3 py-2 lg:hidden">
          <SegmentedControl
            aria-label="Workspace pane"
            value={mobilePane()}
            onValueChange={(value) => {
              if (value === "agent" || value === "source" || value === "pdf") {
                setManualMobilePane(value);
              }
            }}
          >
            <SegmentedControlIndicator />
            <SegmentedControlItem value="agent">Review</SegmentedControlItem>
            <SegmentedControlItem value="source">Source</SegmentedControlItem>
            <SegmentedControlItem value="pdf">PDF</SegmentedControlItem>
          </SegmentedControl>
        </div>

        <div class={ws.body}>
          <aside
            class={[ws.pane, ws.sidebar, ws.agentPane]}
            aria-label="Review and agent"
          >
            <div class={ws.paneHeader}>
              <span class="inline-flex items-center gap-1.5">
                <MessageSquare aria-hidden="true" />
                <span>Review &amp; AI</span>
              </span>
              <span class="font-mono text-[10px]">main.tex:14</span>
            </div>

            <div class="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
              <div
                class={ws.reviewCard}
                data-active={stage() === "request" ? "true" : undefined}
              >
                <div class="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
                  <span class="inline-flex items-center gap-1.5 font-medium text-(--ws-ink)">
                    <span
                      class="inline-grid size-4.5 shrink-0 place-items-center rounded-full text-[8.5px] font-semibold text-(--ws-editor)"
                      style={{ background: "var(--ws-author)" }}
                      aria-hidden="true"
                    >
                      MC
                    </span>
                    <span>Maya Chen</span>
                  </span>
                  <span class="rounded bg-white/6 px-1.5 py-0.5 font-mono text-[10px] text-(--ws-muted)">
                    L14
                  </span>
                </div>
                <p class="text-[11.5px] leading-relaxed text-pretty text-(--ws-kw)">
                  Overlay the ±Ae^(−γt) decay envelope on Figure 1 so Lemma 1.1
                  is clear visually.
                </p>
              </div>

              <Show
                when={hasProposal()}
                fallback={
                  <div class="mt-auto rounded-lg border border-dashed border-(--ws-hairline) px-2.5 py-2 text-[11px] leading-relaxed text-(--ws-dim)">
                    Waiting for Texfolia Agent to draft a LaTeX patch for Figure
                    1…
                  </div>
                }
              >
                <div class={ws.agentCard}>
                  <div class={ws.agentLabel}>
                    <span class="inline-flex items-center gap-1.5">
                      <Bot aria-hidden="true" />
                      <span>Texfolia Agent</span>
                    </span>
                    <span
                      class={ws.agentStatusTag}
                      data-accepted={isAccepted() ? "true" : undefined}
                    >
                      {isAccepted() ? "Accepted" : "Proposed"}
                    </span>
                  </div>

                  <div class="grid gap-1">
                    <div class={ws.toolRow}>
                      <Check aria-hidden="true" />
                      <span class={ws.toolFile}>read_file main.tex</span>
                    </div>
                    <div class={ws.toolRow}>
                      <Check aria-hidden="true" />
                      <span class={ws.toolFile}>figures/envelope.tex</span>
                      <span class="ms-auto shrink-0 text-(--ws-green)">
                        +12
                      </span>
                    </div>
                    <div class={ws.toolRow}>
                      <Check aria-hidden="true" />
                      <span class={ws.toolFile}>pdflatex · 0 errors</span>
                    </div>
                  </div>

                  <p class="text-[11.5px] leading-relaxed text-pretty text-(--ws-muted)">
                    {isPdfUpdated()
                      ? "Applied figures/envelope.tex and recompiled main.pdf with zero warnings."
                      : "Proposed adding figures/envelope.tex and updating the Figure 1 caption."}
                  </p>

                  <div class="flex flex-wrap items-center gap-2 pt-0.5">
                    <Show
                      when={!isAccepted()}
                      fallback={
                        <span class={ws.acceptedChip}>
                          <Check aria-hidden="true" />
                          <span>Accepted by Alex Park</span>
                        </span>
                      }
                    >
                      <UiButton
                        class={ws.acceptBtn}
                        data-pulse={stage() === "propose" ? "true" : undefined}
                        onClick={handleAcceptClick}
                      >
                        <Check aria-hidden="true" />
                        <span>Accept edit</span>
                      </UiButton>
                    </Show>
                  </div>
                </div>
              </Show>
            </div>
          </aside>

          <ExampleSource
            file={activeFile()}
            select={setActiveFile}
            stage={stage()}
            syncAnchor={syncAnchor()}
            onSync={jumpSync}
          />
          <div class={[ws.pane, ws.paneBorderStart, ws.pdfPane]}>
            <div class={ws.paneHeader}>
              <span class="text-foreground inline-flex items-center gap-1.5">
                <FileText aria-hidden="true" />
                <span>main.pdf</span>
              </span>
              <div class="flex items-center gap-2 font-mono text-[10.5px] text-(--ws-muted) tabular-nums">
                <span class="inline-flex items-center gap-1 rounded bg-white/7 px-1.5 py-0.5 font-sans text-[10px] font-medium text-(--ws-ink)">
                  SyncTeX · {syncLines[syncAnchor()]}
                </span>
                <span>1 / 1</span>
              </div>
              <Show when={isCompiling()}>
                <span class={ws.compileBar} aria-hidden="true" />
              </Show>
            </div>
            <TypesetPdf
              pdfUpdated={isPdfUpdated()}
              compiling={isCompiling()}
              syncAnchor={syncAnchor()}
              onSync={jumpSync}
            />
          </div>
        </div>

        <div class={ws.statusBar} aria-label="Workflow playback">
          <div class={ws.statusGroup}>
            <span class="hidden items-center gap-1 sm:inline-flex">
              <CircleX class="size-3" aria-hidden="true" />
              <span>0</span>
              <CircleAlert class="ms-1 size-3" aria-hidden="true" />
              <span>0</span>
            </span>
            <div
              class="flex flex-wrap items-center gap-1"
              role="group"
              aria-label="Workflow steps"
            >
              <For each={heroSteps}>
                {(step, index) => (
                  <UiButton
                    class={ws.stepBtn}
                    aria-current={stage() === step.id ? "step" : undefined}
                    data-done={stageIdx() > index() ? "true" : undefined}
                    onClick={() => handleJump(step.id)}
                  >
                    <span class={ws.stepDot} aria-hidden="true" />
                    <span>{step.label}</span>
                  </UiButton>
                )}
              </For>
            </div>
          </div>

          <div class={ws.statusGroup}>
            <UiButton
              class={ws.replayBtn}
              aria-label="Replay workflow preview"
              onClick={handleReplay}
            >
              <RotateCcw aria-hidden="true" />
              <span>Replay</span>
            </UiButton>
          </div>
        </div>
      </div>
    </section>
  );
}
