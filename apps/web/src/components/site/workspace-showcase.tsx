import {
  Bot,
  Check,
  ChevronDown,
  CircleAlert,
  CircleX,
  FileCode2,
  FileText,
  GitBranch,
  LoaderCircle,
  MessageSquare,
  RotateCcw,
} from "@lucide/solid";
import { Button as UiButton } from "@ui-sdk/solid/button";
import {
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
  TabsTabIcon,
} from "@ui-sdk/solid/tabs";
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";

import { createMiniatureSequence } from "~/components/site/miniature-motion";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";

import ws from "~/styles/workspace-showcase.module.css";

type FileId = "main.tex" | "sections/proofs.tex" | "refs.bib";
type MobilePane = "agent" | "source" | "pdf";
type SyncAnchor = "equation" | "lemma" | "figure";
type HeroStage = "request" | "propose" | "accept" | "updated";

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

const stageOrder: Record<HeroStage, number> = {
  request: 0,
  propose: 1,
  accept: 2,
  updated: 3,
};

const syncLines: Record<SyncAnchor, string> = {
  equation: "main.tex:9",
  lemma: "main.tex:11",
  figure: "main.tex:14",
};

function wavePath(envelope: boolean) {
  return Array.from({ length: 361 }, (_, i) => {
    const t = i / 36;
    const y = Math.exp(-0.22 * t) * (envelope ? 1 : Math.cos(3.6 * t));
    return `${i === 0 ? "M" : "L"}${i},${(-68 * y).toFixed(2)}`;
  }).join(" ");
}

const dampedWave = wavePath(false);
const decayEnvelope = wavePath(true);

function MainTexSource(props: {
  stage: HeroStage;
  syncAnchor: SyncAnchor;
  onSync: (anchor: SyncAnchor) => void;
}) {
  const proposed = () => props.stage === "propose";
  const accepted = () => props.stage === "accept" || props.stage === "updated";

  return (
    <div class={ws.editorSurface} translate="no">
      <ol class={ws.codeList} aria-label="main.tex source">
        <li class={ws.codeLine}>
          <span class={ws.tokKw}>\documentclass</span>
          {"[11pt]{article}"}
        </li>
        <li class={ws.codeLine}>
          <span class={ws.tokKw}>\usepackage</span>
          {"{amsmath,amsthm,pgfplots}"}
        </li>
        <li class={ws.codeLine}>
          <span class={ws.tokKw}>\begin</span>
          {"{document}"}
        </li>
        <li class={ws.codeLine}>
          <span class={ws.tokComment}>% Revision: add ±Ae^(-γt) bounds</span>
        </li>
        <li class={ws.codeLine}>
          <span class={ws.tokCmd}>\section</span>
          {"{Free vibration}"}
        </li>
        <li class={ws.codeLine}>
          For an underdamped mode (
          <span class={ws.tokMath}>$0 &lt; \gamma &lt; \omega_0$</span>),
        </li>
        <li class={ws.codeLine}>
          the displacement decays exponentially in time:
        </li>
        <li class={ws.codeLine}>
          <span class={ws.tokKw}>\begin</span>
          {"{equation}"}
        </li>
        <li
          class={[
            ws.codeLine,
            props.syncAnchor === "equation" ? ws.codeLineSynced : undefined,
          ]}
        >
          <button
            type="button"
            class={ws.codeLineBtn}
            onClick={() => props.onSync("equation")}
          >
            {"  "}
            <span class={ws.tokMath}>
              {"x(t) = A e^{-\\gamma t} \\cos(\\omega t)"}
            </span>
          </button>
        </li>
        <li class={ws.codeLine}>
          <span class={ws.tokKw}>\end</span>
          {"{equation}"}
        </li>
        <li
          class={[
            ws.codeLine,
            props.syncAnchor === "lemma" ? ws.codeLineSynced : undefined,
          ]}
        >
          <button
            type="button"
            class={ws.codeLineBtn}
            onClick={() => props.onSync("lemma")}
          >
            <span class={ws.tokKw}>\input</span>
            {"{sections/proofs.tex}"}
          </button>
        </li>
        <li class={ws.codeLine}>
          <span class={ws.tokKw}>\begin</span>
          {"{figure}[t]"}
        </li>
        <li class={ws.codeLine}>
          {"  "}
          <span class={ws.tokCmd}>\centering</span>
        </li>
        <li
          class={[
            ws.codeLine,
            props.stage === "request" ? ws.codeLineReview : undefined,
            props.syncAnchor === "figure" && !proposed() && !accepted()
              ? ws.codeLineSynced
              : undefined,
          ]}
        >
          <button
            type="button"
            class={ws.codeLineBtn}
            onClick={() => props.onSync("figure")}
          >
            {"  "}
            <span class={ws.tokKw}>\input</span>
            {"{figures/wave.tex}"}
            <Show when={props.stage === "request"}>
              <span class={ws.cursorCaret} aria-hidden="true" />
            </Show>
          </button>
        </li>
        <li
          class={[
            ws.codeLine,
            proposed()
              ? ws.codeLineProposed
              : accepted()
                ? ws.codeLineAdded
                : undefined,
          ]}
        >
          <Show
            when={proposed() || accepted()}
            fallback={<span class={ws.tokComment}>{"  "}% decay envelope</span>}
          >
            <button
              type="button"
              class={ws.codeLineBtn}
              onClick={() => props.onSync("figure")}
            >
              {"  "}
              <span class={ws.tokKw}>\input</span>
              {"{figures/envelope.tex}"}
              <Show
                when={proposed()}
                fallback={<span class={ws.diffTagAccepted}>accepted</span>}
              >
                <span class={ws.diffTag}>proposed</span>
              </Show>
            </button>
          </Show>
        </li>
        <li
          class={[
            ws.codeLine,
            proposed()
              ? ws.codeLineProposed
              : accepted()
                ? ws.codeLineAdded
                : undefined,
          ]}
        >
          {"  "}
          <span class={ws.tokCmd}>\caption</span>
          {"{"}
          {proposed() || accepted()
            ? "Displacement and spectral decay bounds."
            : "Displacement over time."}
          {"}"}
        </li>
        <li class={ws.codeLine}>
          <span class={ws.tokKw}>\end</span>
          {"{figure}"}
        </li>
        <li class={ws.codeLine}>
          <span class={ws.tokKw}>\end</span>
          {"{document}"}
        </li>
      </ol>
    </div>
  );
}

function ProofsTexSource() {
  return (
    <div class={ws.editorSurface} translate="no">
      <ol class={ws.codeList} aria-label="sections/proofs.tex source">
        <li class={ws.codeLine}>
          <span class={ws.tokKw}>\begin</span>
          {"{lemma}[Exponential bound]"}
        </li>
        <li class={ws.codeLine}>
          {"  For every "}
          <span class={ws.tokMath}>$t \ge 0$</span>
          {" and damping constant "}
          <span class={ws.tokMath}>$\gamma &gt; 0$</span>,
        </li>
        <li class={ws.codeLine}>
          {"  "}
          <span class={ws.tokMath}>{"|x(t)| \\le A e^{-\\gamma t}"}</span>.
        </li>
        <li class={ws.codeLine}>
          <span class={ws.tokKw}>\end</span>
          {"{lemma}"}
        </li>
        <li class={ws.codeLine} />
        <li class={ws.codeLine}>
          <span class={ws.tokKw}>\begin</span>
          {"{proof}"}
        </li>
        <li class={ws.codeLine}>
          {"  Because "}
          <span class={ws.tokMath}>{"|\\cos(\\omega t)| \\le 1"}</span>, the
          bound follows
        </li>
        <li class={ws.codeLine}>
          {"  directly from the energy functional in "}
          <span class={ws.tokCmd}>\cite</span>
          {"{evans2022}."}
        </li>
        <li class={ws.codeLine}>
          <span class={ws.tokKw}>\end</span>
          {"{proof}"}
        </li>
      </ol>
    </div>
  );
}

function RefsBibSource() {
  return (
    <div class={ws.editorSurface} translate="no">
      <ol class={ws.codeList} aria-label="refs.bib source">
        <li class={ws.codeLine}>
          <span class={ws.tokKw}>@book</span>
          {"{evans2022,"}
        </li>
        <li class={ws.codeLine}>
          {"  author = "}
          <span class={ws.tokStr}>{"{Lawrence C. Evans}"}</span>,
        </li>
        <li class={ws.codeLine}>
          {"  title  = "}
          <span class={ws.tokStr}>{"{Partial Differential Equations}"}</span>,
        </li>
        <li class={ws.codeLine}>
          {"  year   = "}
          <span class={ws.tokStr}>{"{2022}"}</span>
        </li>
        <li class={ws.codeLine}>{"}"}</li>
        <li class={ws.codeLine} />
        <li class={ws.codeLine}>
          <span class={ws.tokKw}>@article</span>
          {"{trefethen2020,"}
        </li>
        <li class={ws.codeLine}>
          {"  author = "}
          <span class={ws.tokStr}>{"{Lloyd N. Trefethen}"}</span>,
        </li>
        <li class={ws.codeLine}>
          {"  title  = "}
          <span class={ws.tokStr}>{"{Spectra and Pseudospectra}"}</span>,
        </li>
        <li class={ws.codeLine}>
          {"  year   = "}
          <span class={ws.tokStr}>{"{2020}"}</span>
        </li>
        <li class={ws.codeLine}>{"}"}</li>
      </ol>
    </div>
  );
}

function TypesetPdf(props: {
  pdfUpdated: boolean;
  compiling: boolean;
  syncAnchor: SyncAnchor;
  onSync: (anchor: SyncAnchor) => void;
}) {
  return (
    <div class={ws.pdfCanvas}>
      <article
        class={ws.paper}
        data-compiling={props.compiling ? "true" : undefined}
        aria-label="Compiled PDF preview"
      >
        <h3>Spectral Bounds for Damped Oscillators</h3>
        <p class={ws.paperAuthors}>Maya Chen, Alex Park, Kai Rivera</p>
        <p class={ws.paperAffil}>Department of Applied Mathematics</p>

        <h4>1 &nbsp; Free vibration</h4>
        <p>
          For an underdamped mode with ratio <i>0 &lt; γ &lt; ω</i>
          <sub>0</sub>, the displacement decays exponentially in time:
        </p>

        <button
          type="button"
          class={[
            ws.paperEquation,
            ws.paperTarget,
            props.syncAnchor === "equation" ? ws.paperTargetSynced : undefined,
          ]}
          onClick={() => props.onSync("equation")}
        >
          <span />
          <span>
            <i>x</i>(<i>t</i>) = <i>Ae</i>
            <sup>−γt</sup> cos(ω<i>t</i>)
          </span>
          <span class="text-[0.85em] opacity-70">(1)</span>
        </button>

        <button
          type="button"
          class={[
            ws.paperLemma,
            ws.paperTarget,
            props.syncAnchor === "lemma" ? ws.paperTargetSynced : undefined,
          ]}
          onClick={() => props.onSync("lemma")}
        >
          <strong>Lemma 1.1</strong> (Exponential bound). For every <i>t ≥ 0</i>{" "}
          and damping constant <i>γ &gt; 0</i>, |<i>x</i>(<i>t</i>
          )| ≤ <i>Ae</i>
          <sup>−γt</sup>.
        </button>

        <figure class="m-0">
          <button
            type="button"
            class={[
              ws.paperFigure,
              ws.paperTarget,
              props.pdfUpdated
                ? ws.paperFigureUpdated
                : props.syncAnchor === "figure"
                  ? ws.paperTargetSynced
                  : undefined,
            ]}
            onClick={() => props.onSync("figure")}
          >
            <Show when={props.pdfUpdated}>
              <span class={ws.paperUpdatedBadge}>Updated PDF</span>
            </Show>
            <svg
              viewBox="-28 -82 396 184"
              class="mx-auto w-[92%]"
              role="img"
              aria-label={
                props.pdfUpdated
                  ? "Damped oscillation with dashed decay envelope"
                  : "Damped oscillation plot"
              }
            >
              <g stroke="#d6d8df" stroke-width="0.7" fill="none">
                <path d="M0 -68H360 M0 -34H360 M0 34H360 M0 68H360" />
                <path d="M72 -74V74 M144 -74V74 M216 -74V74 M288 -74V74" />
              </g>
              <path
                d="M0 -74V74H362 M0 0H362"
                fill="none"
                stroke="#272a30"
                stroke-width="1"
              />
              <g fill="#454954" font-size="11" font-family="Georgia, serif">
                <For each={[0, 2, 4, 6, 8, 10]}>
                  {(tick) => (
                    <text x={tick * 36} y="92" text-anchor="middle">
                      {tick}
                    </text>
                  )}
                </For>
                <text x="-10" y="-64" text-anchor="end">
                  1
                </text>
                <text x="-10" y="4" text-anchor="end">
                  0
                </text>
                <text x="-10" y="71" text-anchor="end">
                  −1
                </text>
              </g>
              <g fill="none">
                <path
                  d={dampedWave}
                  stroke="#181a20"
                  stroke-width="2.1"
                  stroke-linecap="round"
                />
                <Show when={props.pdfUpdated}>
                  <g
                    class={ws.envelopeGroup}
                    stroke="#2b7a57"
                    stroke-dasharray="5 4"
                    stroke-width="1.65"
                  >
                    <path d={decayEnvelope} />
                    <path d={decayEnvelope} transform="scale(1 -1)" />
                  </g>
                </Show>
              </g>
            </svg>
          </button>
          <figcaption class={ws.paperCaption}>
            <strong>Figure 1.</strong>{" "}
            {props.pdfUpdated
              ? "Displacement and spectral decay bounds ±Ae^(−γt)."
              : "Displacement over time."}
          </figcaption>
        </figure>
      </article>
    </div>
  );
}

export function WorkspaceShowcase() {
  const sequence = createMiniatureSequence<HeroStage>({
    initial: "request",
    final: "updated",
    immediate: true,
    beats: [
      { state: "propose", delayMs: 1150 },
      { state: "accept", delayMs: 2100 },
      { state: "updated", delayMs: 950 },
    ],
  });

  const [activeFile, setActiveFile] = createSignal<FileId>("main.tex");
  const [syncAnchor, setSyncAnchor] = createSignal<SyncAnchor>("figure");
  const [manualMobilePane, setManualMobilePane] = createSignal<
    MobilePane | undefined
  >(undefined);

  const stage = () => sequence.state();
  const stageIdx = () => stageOrder[stage()];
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
      ref={(el) => sequence.bind(el)}
    >
      <div class={ws.window} data-mobile-pane={mobilePane()}>
        <div class={ws.titlebar}>
          <div class={ws.crumbGroup}>
            <span class={ws.crumbBtn}>
              <span>spectral-bounds</span>
              <ChevronDown aria-hidden="true" />
            </span>
            <span class={ws.crumbSlash} aria-hidden="true">
              /
            </span>
            <span class={ws.crumbMuted}>
              <GitBranch aria-hidden="true" />
              <span>main</span>
            </span>
          </div>

          <div class={ws.titleActions}>
            <div class={ws.facepile} aria-label="Active collaborators">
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

        <div class={ws.mobileBar}>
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
            aria-label="Review and assistant"
          >
            <div class={ws.paneHeader}>
              <span class="inline-flex items-center gap-1.5">
                <MessageSquare aria-hidden="true" />
                <span>Review &amp; AI</span>
              </span>
              <span class="font-mono text-[10px]">main.tex:14</span>
            </div>

            <div class={ws.agentScroll}>
              <div
                class={ws.reviewCard}
                data-active={stage() === "request" ? "true" : undefined}
              >
                <div class={ws.reviewHeader}>
                  <span class={ws.reviewAuthor}>
                    <span
                      class={ws.miniAvatar}
                      style={{ background: "var(--ws-author)" }}
                      aria-hidden="true"
                    >
                      MC
                    </span>
                    <span>Maya Chen</span>
                  </span>
                  <span class={ws.reviewAnchor}>L14</span>
                </div>
                <p class={ws.reviewBody}>
                  Overlay the ±Ae^(−γt) decay envelope on Figure 1 so Lemma 1.1
                  is clear visually.
                </p>
              </div>

              <Show
                when={hasProposal()}
                fallback={
                  <div class={ws.waitingHint}>
                    Waiting for Texfolia Assistant to draft a LaTeX patch for
                    Figure 1…
                  </div>
                }
              >
                <div class={ws.agentCard}>
                  <div class={ws.agentLabel}>
                    <span class="inline-flex items-center gap-1.5">
                      <Bot aria-hidden="true" />
                      <span>Texfolia Assistant</span>
                    </span>
                    <span
                      class={ws.agentStatusTag}
                      data-accepted={isAccepted() ? "true" : undefined}
                    >
                      {isAccepted() ? "Accepted" : "Proposed"}
                    </span>
                  </div>

                  <div class={ws.toolList}>
                    <div class={ws.toolRow}>
                      <Check aria-hidden="true" />
                      <span class={ws.toolFile}>read_file main.tex</span>
                    </div>
                    <div class={ws.toolRow}>
                      <Check aria-hidden="true" />
                      <span class={ws.toolFile}>figures/envelope.tex</span>
                      <span class={ws.toolDelta}>+12</span>
                    </div>
                    <div class={ws.toolRow}>
                      <Check aria-hidden="true" />
                      <span class={ws.toolFile}>pdflatex · 0 errors</span>
                    </div>
                  </div>

                  <p class={ws.agentNote}>
                    {isPdfUpdated()
                      ? "Applied figures/envelope.tex and recompiled main.pdf with zero warnings."
                      : "Proposed adding figures/envelope.tex and updating the Figure 1 caption."}
                  </p>

                  <div class={ws.agentActions}>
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

          <Tabs
            value={activeFile()}
            onValueChange={(value) => {
              if (
                value === "main.tex" ||
                value === "sections/proofs.tex" ||
                value === "refs.bib"
              ) {
                setActiveFile(value);
              }
            }}
            class={[ws.pane, ws.paneBorderStart, ws.sourcePane]}
          >
            <TabsList aria-label="Open files" class={ws.tabBar}>
              <TabsTab value="main.tex" class={ws.docTab}>
                <TabsTabIcon>
                  <FileCode2 aria-hidden="true" />
                </TabsTabIcon>
                <span>main.tex</span>
                <span
                  class={ws.modifiedDot}
                  data-visible={hasProposal() ? "true" : undefined}
                  data-accepted={isAccepted() ? "true" : undefined}
                  aria-hidden="true"
                />
              </TabsTab>
              <TabsTab value="sections/proofs.tex" class={ws.docTab}>
                <TabsTabIcon>
                  <FileCode2 aria-hidden="true" />
                </TabsTabIcon>
                <span>proofs.tex</span>
              </TabsTab>
              <TabsTab value="refs.bib" class={ws.docTab}>
                <TabsTabIcon>
                  <FileText aria-hidden="true" />
                </TabsTabIcon>
                <span>refs.bib</span>
              </TabsTab>
            </TabsList>
            <TabsPanel
              value="main.tex"
              class="flex min-h-0 min-w-0 flex-1 flex-col"
            >
              <MainTexSource
                stage={stage()}
                syncAnchor={syncAnchor()}
                onSync={jumpSync}
              />
            </TabsPanel>
            <TabsPanel
              value="sections/proofs.tex"
              class="flex min-h-0 min-w-0 flex-1 flex-col"
            >
              <ProofsTexSource />
            </TabsPanel>
            <TabsPanel
              value="refs.bib"
              class="flex min-h-0 min-w-0 flex-1 flex-col"
            >
              <RefsBibSource />
            </TabsPanel>
          </Tabs>

          <div class={[ws.pane, ws.paneBorderStart, ws.pdfPane]}>
            <div class={ws.paneHeader}>
              <span class="text-foreground inline-flex items-center gap-1.5">
                <FileText aria-hidden="true" />
                <span>main.pdf</span>
              </span>
              <div class={ws.pdfHeaderMeta}>
                <span class={ws.synctexPill}>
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
            <div class={ws.timeline} role="group" aria-label="Workflow steps">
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
