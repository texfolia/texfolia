import {
  BookOpen,
  Braces,
  Check,
  CircleCheck,
  Code2,
  Cpu,
  FileCode2,
  FileText,
  Folder,
  GitBranch,
  GitCommitHorizontal,
  Image,
  Layers,
  Library,
  Search,
  Sparkles,
  SquareTerminal,
  Terminal,
} from "@lucide/solid";

import { LogoMark } from "~/components/ui/logo";

import m from "./product-miniatures.module.css";

export function ReviewSuggestionMiniature() {
  return (
    <div
      class={m.scene}
      role="group"
      aria-label="Accepted suggestion"
      translate="no"
    >
      <div class={m.sourceFrame} aria-hidden="true">
        <div class={m.sourceBar}>
          <FileCode2 />
          <span>main.tex</span>
          <span class={m.sourceMeta}>LaTeX</span>
        </div>
        <div class={m.codeLines}>
          <p>
            <i>15</i>
            <span>\begin{"{figure}"}[t]</span>
          </p>
          <p>
            <i>16</i>
            <span> \centering</span>
          </p>
          <p>
            <i>17</i>
            <span> \input{"{figures/wave.tex}"}</span>
          </p>
          <p class={m.activeLine}>
            <i>18</i>
            <span>
              {"  \\caption{"}
              <mark>Displacement over time.</mark>
              {"}"}
            </span>
          </p>
          <p>
            <i>19</i>
            <span> \label{"{fig:wave}"}</span>
          </p>
          <p>
            <i>20</i>
            <span>\end{"{figure}"}</span>
          </p>
        </div>
      </div>

      <div class={m.review}>
        <div class={m.reviewHead}>
          <span class={m.avatarAmber}>AP</span>
          <strong>Alex Park</strong>
          <small>Suggestion</small>
        </div>
        <p class={m.reviewDiff}>
          Displacement <del>over time</del> <ins>with decay bounds</ins>.
        </p>
        <div class={m.reviewFoot}>
          <span class={m.status}>
            <CircleCheck />
            Accepted by Maya Chen
          </span>
        </div>
      </div>
    </div>
  );
}

export function McpAgentMiniature() {
  return (
    <div
      class={m.scene}
      role="group"
      aria-label="MCP connection"
      translate="no"
    >
      <div class={m.matrixWrap}>
        <div class={m.matrix} aria-hidden="true">
          <div class={m.tile}>
            <Braces />
          </div>
          <div class={m.tile}>
            <Terminal />
          </div>
          <div class={m.tile}>
            <FileCode2 />
          </div>
          <div class={m.tile}>
            <GitBranch />
          </div>
          <div class={m.tile}>
            <Folder />
          </div>

          <div class={m.tile}>
            <SquareTerminal />
          </div>
          <div class={m.tile}>
            <Sparkles />
          </div>
          <div class={m.hubTile}>
            <LogoMark />
          </div>
          <div class={m.tile}>
            <Code2 />
          </div>
          <div class={m.tile}>
            <FileText />
          </div>

          <div class={m.tile}>
            <Search />
          </div>
          <div class={m.tile}>
            <Cpu />
          </div>
          <div class={m.tile}>
            <BookOpen />
          </div>
          <div class={m.tile}>
            <Layers />
          </div>
          <div class={m.tile}>
            <Library />
          </div>
        </div>

        <div class={m.mcpPill}>
          <span class={m.liveDot} aria-hidden="true" />
          <span class={m.mcpStatus}>Connected</span>
          <span class={m.mcpClients}>Claude · Cursor · Codex</span>
        </div>
      </div>
    </div>
  );
}

export function LiveCoeditMiniature() {
  return (
    <div
      class={m.scene}
      role="group"
      aria-label="Coauthors editing a paragraph"
      translate="no"
    >
      <div class={m.sheet}>
        <div class={m.sheetHeader} aria-hidden="true">
          <span>§ 2. Spectral bounds</span>
          <span class={m.syncTag}>main.tex:18 ↔ PDF p. 1</span>
        </div>
        <div class={m.manuscript}>
          <p aria-hidden="true">
            We consider a spring moving through a viscous fluid.
          </p>
          <p>
            Each{" "}
            <span>
              oscillation<b>Maya</b>
            </span>{" "}
            is smaller than the last. The amplitude{" "}
            <span>
              decays<b>Alex</b>
            </span>{" "}
            exponentially.
          </p>
          <p aria-hidden="true">
            Figure 1 shows the resulting displacement over time.
          </p>
        </div>
      </div>
    </div>
  );
}

export function GitSyncMiniature() {
  return (
    <div class={m.scene} role="group" aria-label="Git commit" translate="no">
      <div class={m.history}>
        <svg
          aria-hidden="true"
          width="42"
          height="248"
          viewBox="0 0 42 248"
          fill="none"
          stroke-width="1.5"
        >
          <path stroke="rgba(255,255,255,0.16)" d="M12 0V248" />
          <path
            stroke="rgba(161,151,223,0.45)"
            d="M12 124C12 150 32 140 32 168V248"
          />
          <g fill="#0a0b0d">
            <circle cx="12" cy="54" r="4" stroke="rgba(255,255,255,0.32)" />
            <circle cx="32" cy="194" r="4" stroke="rgba(161,151,223,0.65)" />
            <circle
              cx="12"
              cy="124"
              r="9"
              stroke="#5ec29f"
              stroke-opacity=".22"
              stroke-width="4"
            />
            <circle cx="12" cy="124" r="4.5" stroke="#5ec29f" />
          </g>
        </svg>
        <div class={m.commits}>
          <div class={m.commitGhost}>
            <GitBranch />
            <span>main</span>
            <span class={m.commitAge}>2h</span>
          </div>
          <div class={m.commit}>
            <strong>Add decay bounds to Figure 1</strong>
            <div class={m.commitMeta}>
              <GitCommitHorizontal />
              <span>7c3e91a</span>
              <span class={m.commitDiff}>+14 −3</span>
              <span class={m.status}>
                <Check />
                Synced
              </span>
            </div>
          </div>
          <div class={m.commitGhost}>
            <Image />
            <span>Update wave plot</span>
            <span class={m.commitAge}>4a91f0c</span>
          </div>
        </div>
      </div>
    </div>
  );
}
