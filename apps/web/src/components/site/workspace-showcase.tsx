import {
  ArrowLeft,
  Bot,
  Check,
  ChevronDown,
  CircleAlert,
  CircleX,
  FileCode2,
  Files,
  FileText,
  FolderOpen,
  GitBranch,
  ListTree,
  LoaderCircle,
  Play,
  RotateCcw,
  Save,
  Search,
  Settings,
  Share2,
  Terminal,
} from "@lucide/solid";
import { Button as UiButton } from "@ui-sdk/solid/button";
import {
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
  TabsTabIcon,
} from "@ui-sdk/solid/tabs";
import { createSignal, For, Match, Show, Switch } from "solid-js";

import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";

import ws from "~/styles/workspace-showcase.module.css";

type FileId = "main.tex" | "sections/proofs.tex" | "refs.bib";
type RightTab = "project" | "outline" | "git";
type MobilePane = "agent" | "source" | "pdf";
type SyncAnchor = "equation" | "lemma" | "figure";
type TexEngine = "pdflatex" | "xelatex" | "lualatex";

const engines: readonly TexEngine[] = ["pdflatex", "xelatex", "lualatex"];

const syncLines: Record<SyncAnchor, string> = {
  equation: "main.tex:9",
  lemma: "main.tex:11",
  figure: "main.tex:15",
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
  applied: boolean;
  syncAnchor: SyncAnchor;
  onSync: (anchor: SyncAnchor) => void;
}) {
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
          <span class={ws.tokComment}>% Click Equation, Lemma, or Figure</span>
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
            ws.codeLineActive,
            props.syncAnchor === "figure" && !props.applied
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
            <span class={ws.cursorCaret} aria-hidden="true" />
          </button>
        </li>
        <Show when={props.applied}>
          <li
            class={[
              ws.codeLine,
              props.syncAnchor === "figure"
                ? ws.codeLineSynced
                : ws.codeLineAdded,
            ]}
          >
            <button
              type="button"
              class={ws.codeLineBtn}
              onClick={() => props.onSync("figure")}
            >
              {"  "}
              <span class={ws.tokKw}>\input</span>
              {"{figures/envelope.tex}"}
            </button>
          </li>
        </Show>
        <li class={ws.codeLine}>
          {"  "}
          <span class={ws.tokCmd}>\caption</span>
          {"{"}
          {props.applied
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
  applied: boolean;
  syncAnchor: SyncAnchor;
  onSync: (anchor: SyncAnchor) => void;
}) {
  return (
    <div class={ws.pdfCanvas}>
      <article class={ws.paper} aria-label="Compiled PDF preview">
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
              props.syncAnchor === "figure" ? ws.paperTargetSynced : undefined,
            ]}
            onClick={() => props.onSync("figure")}
          >
            <svg
              viewBox="-28 -82 396 184"
              class="mx-auto w-[92%]"
              role="img"
              aria-label={
                props.applied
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
                <Show when={props.applied}>
                  <g
                    stroke="#525660"
                    stroke-dasharray="5 4"
                    stroke-width="1.5"
                    opacity="0.9"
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
            {props.applied
              ? "Displacement and spectral decay bounds ±Ae^(−γt)."
              : "Displacement over time."}
          </figcaption>
        </figure>
      </article>
    </div>
  );
}

export function WorkspaceShowcase() {
  const [activeFile, setActiveFile] = createSignal<FileId>("main.tex");
  const [rightTab, setRightTab] = createSignal<RightTab>("project");
  const [agentOpen, setAgentOpen] = createSignal(true);
  const [applied, setApplied] = createSignal(true);
  const [compiling, setCompiling] = createSignal(false);
  const [buildTime, setBuildTime] = createSignal("1.1s");
  const [engine, setEngine] = createSignal<TexEngine>("pdflatex");
  const [syncAnchor, setSyncAnchor] = createSignal<SyncAnchor>("figure");
  const [engaged, setEngaged] = createSignal(false);
  const [mobilePane, setMobilePane] = createSignal<MobilePane>("source");

  let compileTimer: ReturnType<typeof setTimeout> | undefined;

  function triggerCompile() {
    clearTimeout(compileTimer);
    setEngaged(true);
    setCompiling(true);
    return new Promise<void>((resolve) => {
      compileTimer = setTimeout(() => {
        setCompiling(false);
        const speed =
          engine() === "lualatex"
            ? "1.4s"
            : engine() === "xelatex"
              ? "1.2s"
              : applied()
                ? "1.1s"
                : "0.9s";
        setBuildTime(speed);
        resolve();
      }, 420);
    });
  }

  function toggleApply() {
    const next = !applied();
    setApplied(next);
    setActiveFile("main.tex");
    setSyncAnchor("figure");
    void triggerCompile();
  }

  function cycleEngine() {
    const next = engines[(engines.indexOf(engine()) + 1) % engines.length]!;
    setEngine(next);
    void triggerCompile();
  }

  function jumpSync(anchor: SyncAnchor) {
    setEngaged(true);
    setSyncAnchor(anchor);
    setActiveFile("main.tex");
  }

  return (
    <section
      id="workspace"
      class={ws.stage}
      aria-label="Interactive editor demo"
    >
      <div
        class={ws.window}
        data-mobile-pane={mobilePane()}
        data-engaged={engaged() ? "true" : undefined}
      >
        <div class={ws.titlebar}>
          <div class={ws.crumbGroup}>
            <span class={ws.iconBtn} aria-hidden="true">
              <ArrowLeft />
            </span>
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
            <span class={ws.kbdPill} aria-hidden="true">
              <Search />
              <span>Search files</span>
            </span>
            <span
              class={[ws.iconBtn, "hidden sm:inline-flex"]}
              aria-hidden="true"
            >
              <Save />
            </span>
            <span
              class={[ws.iconBtn, "hidden sm:inline-flex"]}
              aria-hidden="true"
            >
              <Share2 />
            </span>
            <span
              class={[ws.iconBtn, "hidden md:inline-flex"]}
              aria-hidden="true"
            >
              <Settings />
            </span>
            <UiButton
              class={ws.compileBtn}
              pendingAnnouncement="Compiling"
              onClick={triggerCompile}
            >
              <Play data-show="idle" fill="currentColor" aria-hidden="true" />
              <LoaderCircle
                data-show="pending"
                class="motion-safe:animate-spin"
                aria-hidden="true"
              />
              <span>Compile</span>
            </UiButton>
          </div>
        </div>

        <div class={ws.mobileBar}>
          <SegmentedControl
            aria-label="Workspace pane"
            value={mobilePane()}
            onValueChange={(value) => {
              if (value === "agent" || value === "source" || value === "pdf") {
                setMobilePane(value);
              }
            }}
          >
            <SegmentedControlIndicator />
            <SegmentedControlItem value="agent">Agent</SegmentedControlItem>
            <SegmentedControlItem value="source">Source</SegmentedControlItem>
            <SegmentedControlItem value="pdf">PDF</SegmentedControlItem>
          </SegmentedControl>
        </div>

        <div class={[ws.body, !agentOpen() ? ws.bodyNoLeft : undefined]}>
          <Show when={agentOpen()}>
            <aside
              class={[ws.pane, ws.sidebar, ws.agentPane]}
              aria-label="Agent"
            >
              <div class={ws.paneHeader}>
                <span class="inline-flex items-center gap-1.5">
                  <Bot aria-hidden="true" />
                  <span>Agent</span>
                </span>
                <span class="font-mono text-[10px]">Figure 1</span>
              </div>

              <div class={ws.agentScroll}>
                <div class={ws.promptCard}>
                  Add the exponential decay envelope to Figure 1 and verify the{" "}
                  {engine()} build.
                </div>

                <div class="grid gap-2">
                  <div class={ws.agentLabel}>
                    <Terminal aria-hidden="true" />
                    <span>Texfolia Agent</span>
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
                      <span class={ws.toolFile}>
                        {compiling()
                          ? `compiling ${engine()}…`
                          : `${engine()} · ${buildTime()}`}
                      </span>
                    </div>
                  </div>
                  <p class={ws.agentNote}>
                    {applied()
                      ? `Included figures/envelope.tex in Figure 1 and verified zero warnings with ${engine()}.`
                      : "Envelope patch reverted. Re-apply to plot ±Ae^(−γt) bounds on Figure 1."}
                  </p>
                  <div class={ws.agentActions}>
                    <UiButton class={ws.agentPrimaryBtn} onClick={toggleApply}>
                      {applied() ? "Revert edit" : "Apply edit"}
                    </UiButton>
                    <UiButton
                      class={ws.agentGhostBtn}
                      aria-label="Recompile preview"
                      onClick={triggerCompile}
                    >
                      <RotateCcw class="size-3" aria-hidden="true" />
                      <span>Rebuild</span>
                    </UiButton>
                  </div>
                </div>
              </div>

              <div class={ws.agentComposer}>
                <div class={ws.composerBox} aria-hidden="true">
                  <span>Ask agent to edit or cite…</span>
                  <span class="font-mono text-[10px]">⏎</span>
                </div>
              </div>
            </aside>
          </Show>

          <Tabs
            value={activeFile()}
            onValueChange={(value) => {
              if (
                value === "main.tex" ||
                value === "sections/proofs.tex" ||
                value === "refs.bib"
              ) {
                setEngaged(true);
                setActiveFile(value);
              }
            }}
            class={[
              ws.pane,
              agentOpen() ? ws.paneBorderStart : undefined,
              ws.sourcePane,
            ]}
          >
            <TabsList aria-label="Open files" class={ws.tabBar}>
              <TabsTab value="main.tex" class={ws.docTab}>
                <TabsTabIcon>
                  <FileCode2 aria-hidden="true" />
                </TabsTabIcon>
                <span>main.tex</span>
                <Show when={applied()}>
                  <span class={ws.modifiedDot} aria-hidden="true" />
                </Show>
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
                applied={applied()}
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
            </div>
            <TypesetPdf
              applied={applied()}
              syncAnchor={syncAnchor()}
              onSync={jumpSync}
            />
          </div>

          <aside
            class={[ws.pane, ws.sidebar, ws.paneBorderStart, ws.rightPane]}
            aria-label="Project sidebar"
          >
            <div class={ws.paneHeader}>
              <span>
                {rightTab() === "project"
                  ? "Project"
                  : rightTab() === "outline"
                    ? "Outline"
                    : "Git"}
              </span>
            </div>
            <Switch>
              <Match when={rightTab() === "project"}>
                <div class={ws.treeList}>
                  <button
                    type="button"
                    class={ws.treeItem}
                    data-active={activeFile() === "main.tex"}
                    onClick={() => setActiveFile("main.tex")}
                  >
                    <FileCode2 aria-hidden="true" />
                    <span class="truncate">main.tex</span>
                    <Show when={applied()}>
                      <span class={ws.gitBadgeM}>M</span>
                    </Show>
                  </button>
                  <div class={ws.treeDir}>
                    <FolderOpen aria-hidden="true" />
                    <span>sections</span>
                  </div>
                  <button
                    type="button"
                    class={[ws.treeItem, ws.treeIndent]}
                    data-active={activeFile() === "sections/proofs.tex"}
                    onClick={() => setActiveFile("sections/proofs.tex")}
                  >
                    <FileCode2 aria-hidden="true" />
                    <span class="truncate">proofs.tex</span>
                  </button>
                  <div class={ws.treeDir}>
                    <FolderOpen aria-hidden="true" />
                    <span>figures</span>
                  </div>
                  <div class={[ws.treeItem, ws.treeIndent]}>
                    <FileText aria-hidden="true" />
                    <span class="truncate">wave.tex</span>
                  </div>
                  <Show when={applied()}>
                    <div class={[ws.treeItem, ws.treeIndent]}>
                      <FileText aria-hidden="true" />
                      <span class="truncate">envelope.tex</span>
                      <span class={ws.gitBadgeA}>A</span>
                    </div>
                  </Show>
                  <button
                    type="button"
                    class={ws.treeItem}
                    data-active={activeFile() === "refs.bib"}
                    onClick={() => setActiveFile("refs.bib")}
                  >
                    <FileText aria-hidden="true" />
                    <span class="truncate">refs.bib</span>
                  </button>
                  <div class={ws.treeItem}>
                    <FileText aria-hidden="true" />
                    <span class="truncate">texfolia.toml</span>
                  </div>
                </div>
              </Match>
              <Match when={rightTab() === "outline"}>
                <div class={ws.treeList}>
                  <button
                    type="button"
                    class={ws.treeItem}
                    data-active={syncAnchor() === "equation"}
                    onClick={() => jumpSync("equation")}
                  >
                    <span class="truncate">Equation (1)</span>
                  </button>
                  <button
                    type="button"
                    class={[ws.treeItem, ws.treeIndent]}
                    data-active={syncAnchor() === "lemma"}
                    onClick={() => jumpSync("lemma")}
                  >
                    <span class="truncate">Lemma 1.1</span>
                  </button>
                  <button
                    type="button"
                    class={[ws.treeItem, ws.treeIndent]}
                    data-active={syncAnchor() === "figure"}
                    onClick={() => jumpSync("figure")}
                  >
                    <span class="truncate">Figure 1</span>
                  </button>
                </div>
              </Match>
              <Match when={rightTab() === "git"}>
                <div class={ws.treeList}>
                  <div class={ws.treeDir}>
                    <GitBranch aria-hidden="true" />
                    <span>main · origin/main</span>
                  </div>
                  <Show
                    when={applied()}
                    fallback={
                      <p class="text-muted-foreground px-2 py-1 text-[11px]">
                        Working tree clean.
                      </p>
                    }
                  >
                    <button
                      type="button"
                      class={ws.treeItem}
                      onClick={() => setActiveFile("main.tex")}
                    >
                      <span class="truncate">main.tex</span>
                      <span class={ws.gitBadgeM}>M</span>
                    </button>
                    <div class={ws.treeItem}>
                      <span class="truncate">figures/envelope.tex</span>
                      <span class={ws.gitBadgeA}>A</span>
                    </div>
                  </Show>
                </div>
              </Match>
            </Switch>
          </aside>
        </div>

        <div class={ws.statusBar} aria-label="Workspace status">
          <div class={ws.statusGroup}>
            <button
              type="button"
              class={[ws.statusBtn, "hidden lg:inline-flex"]}
              aria-label="Toggle agent sidebar"
              aria-pressed={agentOpen() ? "true" : "false"}
              onClick={() => setAgentOpen((open) => !open)}
            >
              <Bot aria-hidden="true" />
            </button>
            <span class="inline-flex items-center gap-1 px-1.5">
              <CircleX class="size-3" aria-hidden="true" />
              <span>0</span>
              <CircleAlert class="ms-1 size-3" aria-hidden="true" />
              <span>0</span>
            </span>
            <span
              class="inline-flex items-center gap-1.5 truncate px-1.5"
              role="status"
              aria-live="polite"
            >
              <span class={ws.statusOkDot} aria-hidden="true" />
              <span class="truncate">
                {compiling()
                  ? `Compiling with ${engine()}…`
                  : `${engine()} · ${buildTime()}`}
              </span>
            </span>
          </div>

          <div class={ws.statusGroup}>
            <button
              type="button"
              class={[ws.statusBtn, "hidden font-mono sm:inline-flex"]}
              aria-label="Switch TeX engine"
              onClick={cycleEngine}
            >
              {engine()}
            </button>
            <span class="hidden px-1.5 font-mono text-[10.5px] md:inline">
              {activeFile()}
            </span>
            <button
              type="button"
              class={[ws.statusBtn, "hidden xl:inline-flex"]}
              aria-label="Outline panel"
              aria-pressed={rightTab() === "outline" ? "true" : "false"}
              onClick={() => setRightTab("outline")}
            >
              <ListTree aria-hidden="true" />
            </button>
            <button
              type="button"
              class={[ws.statusBtn, "hidden xl:inline-flex"]}
              aria-label="Git panel"
              aria-pressed={rightTab() === "git" ? "true" : "false"}
              onClick={() => setRightTab("git")}
            >
              <GitBranch aria-hidden="true" />
            </button>
            <button
              type="button"
              class={[ws.statusBtn, "hidden xl:inline-flex"]}
              aria-label="Project files panel"
              aria-pressed={rightTab() === "project" ? "true" : "false"}
              onClick={() => setRightTab("project")}
            >
              <Files aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
