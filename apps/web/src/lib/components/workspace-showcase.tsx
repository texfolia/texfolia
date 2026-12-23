import {
  Bot,
  Check,
  FileCode2,
  FileText,
  Folder,
  GitBranch,
  Library,
  Sparkles,
} from "lucide-react";

import { TypesetPdf } from "./typeset-pdf.tsx";

import ws from "./workspace-showcase.module.css";

export function WorkspaceShowcase() {
  return (
    <div
      className={ws.window}
      role="group"
      aria-label="Shared research workspace"
      translate="no"
    >
      <div className={ws.bar}>
        <div className={ws.barLeft}>
          <span className={ws.projectName}>
            <Folder /> Damped oscillators
          </span>
          <span className={ws.branch}>
            <GitBranch /> main
          </span>
        </div>
        <div className={ws.barCenter} aria-hidden="true">
          <span className={ws.tabActive}>
            <FileCode2 /> main.tex
          </span>
          <span className={ws.tabMuted}>
            <FileText /> main.pdf
          </span>
        </div>
        <div className={ws.barRight}>
          <span className={ws.buildPill} aria-hidden="true">
            <span className={ws.buildDot} /> pdfLaTeX
          </span>
          <span
            className={ws.people}
            aria-label="Maya Chen and Alex Park online"
          >
            <span className={ws.maya}>MC</span>
            <span className={ws.alex}>AP</span>
          </span>
        </div>
      </div>
      <div className={ws.workspace}>
        <aside className={ws.files} aria-hidden="true">
          <div className={ws.paneLabel}>Files</div>
          <div className={ws.fileList}>
            <span className={ws.fileActive}>
              <FileCode2 /> main.tex
            </span>
            <span>
              <FileCode2 /> proofs.tex
            </span>
            <span>
              <Folder /> figures
            </span>
            <span className={ws.fileNested}>
              <FileCode2 /> wave.tex
            </span>
            <span>
              <Library /> refs.bib
            </span>
          </div>
          <div className={ws.outline}>
            <div className={ws.paneLabel}>Outline</div>
            <span>1. Introduction</span>
            <span className={ws.outlineActive}>2. Spectral bounds</span>
            <span>3. Numerical stability</span>
          </div>
        </aside>
        <TypesetPdf />
        <div className={ws.thread}>
          <div className={ws.threadHeader}>
            <Sparkles />
            <span>Agent</span>
            <span className={ws.threadMeta}>Review</span>
          </div>
          <div className={ws.message}>
            <div className={ws.messageAuthor}>
              <span className={ws.alex}>AP</span>
              <strong>Alex Park</strong>
              <span className={ws.timestamp}>2m</span>
            </div>
            <p>Add decay bounds to Figure&nbsp;1?</p>
          </div>
          <div className={ws.message}>
            <div className={ws.messageAuthor}>
              <span className={ws.agentAvatar}>
                <Bot />
              </span>
              <strong>Texfolia Agent</strong>
              <span className={ws.timestamp}>1m</span>
            </div>
            <p>
              Added dashed upper and lower decay envelopes and updated the
              caption.
            </p>
            <div className={ws.patch}>
              <FileCode2 />
              <span>figures/wave.tex</span>
              <span className={ws.patchStat}>+2</span>
            </div>
          </div>
          <div className={ws.decision}>
            <span className={ws.maya}>MC</span>
            <strong>Maya Chen</strong>
            <span className={ws.accepted}>
              <Check /> Accepted
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
