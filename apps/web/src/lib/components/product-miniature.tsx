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
} from "lucide-react";

import { LogoMark } from "./icons/logo-mark.tsx";

import m from "./product-miniatures.module.css";

export function ProductMiniature({
  kind,
}: {
  kind: "review" | "mcp" | "coedit" | "git";
}) {
  return kind === "review" ? (
    <div
      className={m.scene}
      role="group"
      aria-label="Accepted suggestion"
      translate="no"
    >
      <div className={m.sourceFrame} aria-hidden="true">
        <div className={m.sourceBar}>
          <FileCode2 />
          <span>main.tex</span>
          <span className={m.sourceMeta}>LaTeX</span>
        </div>
        <div className={m.codeLines}>
          <p>
            <i>15</i>
            <span>{"\\begin{figure}[t]"}</span>
          </p>
          <p>
            <i>16</i>
            <span>{" \\centering"}</span>
          </p>
          <p>
            <i>17</i>
            <span>{" \\input{figures/wave.tex}"}</span>
          </p>
          <p className={m.activeLine}>
            <i>18</i>
            <span>
              {"  \\caption{"}
              <mark>Displacement over time.</mark>
              {"}"}
            </span>
          </p>
          <p>
            <i>19</i>
            <span>{" \\label{fig:wave}"}</span>
          </p>
          <p>
            <i>20</i>
            <span>{"\\end{figure}"}</span>
          </p>
        </div>
      </div>
      <div className={m.review}>
        <div className={m.reviewHead}>
          <span className={m.avatarAmber}>AP</span>
          <strong>Alex Park</strong>
          <small>Suggestion</small>
        </div>
        <p className={m.reviewDiff}>
          Displacement <del>over time</del> <ins>with decay bounds</ins>.
        </p>
        <div className={m.reviewFoot}>
          <span className={m.status}>
            <CircleCheck /> Accepted by Maya Chen
          </span>
        </div>
      </div>
    </div>
  ) : kind === "mcp" ? (
    <div
      className={m.scene}
      role="group"
      aria-label="MCP connection"
      translate="no"
    >
      <div className={m.matrixWrap}>
        <div className={m.matrix} aria-hidden="true">
          <div className={m.tile}>
            <Braces />
          </div>
          <div className={m.tile}>
            <Terminal />
          </div>
          <div className={m.tile}>
            <FileCode2 />
          </div>
          <div className={m.tile}>
            <GitBranch />
          </div>
          <div className={m.tile}>
            <Folder />
          </div>
          <div className={m.tile}>
            <SquareTerminal />
          </div>
          <div className={m.tile}>
            <Sparkles />
          </div>
          <div className={m.hubTile}>
            <LogoMark />
          </div>
          <div className={m.tile}>
            <Code2 />
          </div>
          <div className={m.tile}>
            <FileText />
          </div>
          <div className={m.tile}>
            <Search />
          </div>
          <div className={m.tile}>
            <Cpu />
          </div>
          <div className={m.tile}>
            <BookOpen />
          </div>
          <div className={m.tile}>
            <Layers />
          </div>
          <div className={m.tile}>
            <Library />
          </div>
        </div>
        <div className={m.mcpPill}>
          <span className={m.liveDot} aria-hidden="true" />
          <span className={m.mcpStatus}>Connected</span>
          <span className={m.mcpClients}>Claude · Cursor · Codex</span>
        </div>
      </div>
    </div>
  ) : kind === "coedit" ? (
    <div
      className={m.scene}
      role="group"
      aria-label="Coauthors editing a paragraph"
      translate="no"
    >
      <div className={m.sheet}>
        <div className={m.sheetHeader} aria-hidden="true">
          <span>§ 2. Spectral bounds</span>
          <span className={m.syncTag}>main.tex:18 ↔ PDF p. 1</span>
        </div>
        <div className={m.manuscript}>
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
  ) : (
    <div
      className={m.scene}
      role="group"
      aria-label="Git commit"
      translate="no"
    >
      <div className={m.history}>
        <svg
          aria-hidden="true"
          width="42"
          height="248"
          viewBox="0 0 42 248"
          fill="none"
          strokeWidth="1.5"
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
              strokeOpacity=".22"
              strokeWidth="4"
            />
            <circle cx="12" cy="124" r="4.5" stroke="#5ec29f" />
          </g>
        </svg>
        <div className={m.commits}>
          <div className={m.commitGhost}>
            <GitBranch />
            <span>main</span>
            <span className={m.commitAge}>2h</span>
          </div>
          <div className={m.commit}>
            <strong>Add decay bounds to Figure 1</strong>
            <div className={m.commitMeta}>
              <GitCommitHorizontal />
              <span>7c3e91a</span>
              <span className={m.commitDiff}>+14 −3</span>
              <span className={m.status}>
                <Check /> Synced
              </span>
            </div>
          </div>
          <div className={m.commitGhost}>
            <Image />
            <span>Update wave plot</span>
            <span className={m.commitAge}>4a91f0c</span>
          </div>
        </div>
      </div>
    </div>
  );
}
