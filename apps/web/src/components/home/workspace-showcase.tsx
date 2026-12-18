import {
  Bot,
  Check,
  FileCode2,
  FileText,
  Folder,
  GitBranch,
  Library,
  Sparkles,
} from "@lucide/solid";

import { TypesetPdf } from "./typeset-pdf";

import ws from "./workspace-showcase.module.css";

export function WorkspaceShowcase() {
  return (
    <div
      class={ws.window}
      role="group"
      aria-label="Shared research workspace"
      translate="no"
    >
      <div class={ws.bar}>
        <div class={ws.barLeft}>
          <span class={ws.projectName}>
            <Folder /> Damped oscillators
          </span>
          <span class={ws.branch}>
            <GitBranch /> main
          </span>
        </div>
        <div class={ws.barCenter} aria-hidden="true">
          <span class={ws.tabActive}>
            <FileCode2 /> main.tex
          </span>
          <span class={ws.tabMuted}>
            <FileText /> main.pdf
          </span>
        </div>
        <div class={ws.barRight}>
          <span class={ws.buildPill} aria-hidden="true">
            <span class={ws.buildDot} />
            pdfLaTeX
          </span>
          <span class={ws.people} aria-label="Maya Chen and Alex Park online">
            <span class={ws.maya}>MC</span>
            <span class={ws.alex}>AP</span>
          </span>
        </div>
      </div>

      <div class={ws.workspace}>
        <aside class={ws.files} aria-hidden="true">
          <div class={ws.paneLabel}>Files</div>
          <div class={ws.fileList}>
            <span class={ws.fileActive}>
              <FileCode2 /> main.tex
            </span>
            <span>
              <FileCode2 /> proofs.tex
            </span>
            <span>
              <Folder /> figures
            </span>
            <span class={ws.fileNested}>
              <FileCode2 /> wave.tex
            </span>
            <span>
              <Library /> refs.bib
            </span>
          </div>
          <div class={ws.outline}>
            <div class={ws.paneLabel}>Outline</div>
            <span>1. Introduction</span>
            <span class={ws.outlineActive}>2. Spectral bounds</span>
            <span>3. Numerical stability</span>
          </div>
        </aside>

        <TypesetPdf />

        <div class={ws.thread}>
          <div class={ws.threadHeader}>
            <Sparkles />
            <span>Agent</span>
            <span class={ws.threadMeta}>Review</span>
          </div>

          <div class={ws.message}>
            <div class={ws.messageAuthor}>
              <span class={ws.alex}>AP</span>
              <strong>Alex Park</strong>
              <span class={ws.timestamp}>2m</span>
            </div>
            <p>Add decay bounds to Figure&nbsp;1?</p>
          </div>

          <div class={ws.message}>
            <div class={ws.messageAuthor}>
              <span class={ws.agentAvatar}>
                <Bot />
              </span>
              <strong>Texfolia Agent</strong>
              <span class={ws.timestamp}>1m</span>
            </div>
            <p>
              Added dashed upper and lower decay envelopes and updated the
              caption.
            </p>
            <div class={ws.patch}>
              <FileCode2 />
              <span>figures/wave.tex</span>
              <span class={ws.patchStat}>+2</span>
            </div>
          </div>

          <div class={ws.decision}>
            <span class={ws.maya}>MC</span>
            <strong>Maya Chen</strong>
            <span class={ws.accepted}>
              <Check /> Accepted
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
