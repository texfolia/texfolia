import { Button } from "@texfolia/ui/components/button";
import { toast } from "@texfolia/ui/components/toast";
import { useEffect, useRef, useState } from "react";
import { pdfjs } from "react-pdf";

import { useStableCallback } from "#/hooks/use-stable-callback";
import type { SyncTexBox, SyncTexHandle } from "#/lib/editor/latex/synctex";
import { useAppShortcut } from "#/lib/shortcuts/shortcuts-provider";
import { useTheme } from "#/lib/theme/theme-provider";
import { usePdfActions } from "#/routes/project/$projectId/-hooks/use-pdf-actions";
import { usePdfSearch } from "#/routes/project/$projectId/-hooks/use-pdf-search";
import {
  type PdfFile,
  usePdfVersions,
} from "#/routes/project/$projectId/-hooks/use-pdf-versions";
import {
  usePdfView,
  type VisiblePages,
} from "#/routes/project/$projectId/-hooks/use-pdf-view";

import { PdfPassword } from "./pdf-password";
import { getPdfWorkerUrl } from "./pdf-preload";
import { PdfSearch } from "./pdf-search";
import { PdfToolbar } from "./pdf-toolbar";
import { PdfVersion } from "./pdf-version";

import "react-pdf/dist/Page/TextLayer.css";
import "react-pdf/dist/Page/AnnotationLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = getPdfWorkerUrl();

type PdfSync = {
  index: SyncTexHandle;
  reveal: (path: string, line: number) => void;
  target: SyncTexBox | null;
  /**
   * Edits made the PDF out of date, so neither direction navigates. The
   * pages keep their props, so the first edit after a compile renders none.
   */
  stale: boolean;
};
type PdfViewerProps = {
  file: PdfFile;
  filename?: string;
  sync?: PdfSync;
  onBeforeDownload?: () => Promise<File | null>;
};

export default function PdfViewer({
  file,
  filename,
  sync,
  onBeforeDownload,
}: PdfViewerProps) {
  return (
    <PdfPanel
      file={file}
      sync={sync}
      onBeforeDownload={onBeforeDownload}
      filename={filename ?? (file instanceof File ? file.name : "document.pdf")}
    />
  );
}

function PdfPanel({
  file,
  filename,
  sync,
  onBeforeDownload,
}: PdfViewerProps & { filename: string }) {
  const { pdfMode, mode } = useTheme(({ appearance, theme }) => ({
    pdfMode: appearance.pdfMode,
    mode: theme.mode,
  }));
  const viewport = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState<VisiblePages>({
    first: 0,
    last: 0,
    current: 0,
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchFocus, setSearchFocus] = useState(0);
  const documents = usePdfVersions(file, visible);
  const { versions, front, shown, current, password } = documents;
  const view = usePdfView({ viewport, front, setVisible });
  const { pages, goToPoint } = view;
  const actions = usePdfActions({
    file,
    filename,
    pdf: shown?.pdf,
    onBeforeDownload,
  });
  const { printing } = actions;
  const lastActionError = useRef("");
  useEffect(() => {
    if (!actions.error) {
      lastActionError.current = "";
      return;
    }
    if (lastActionError.current === actions.error) return;
    lastActionError.current = actions.error;
    toast.add({
      title: "PDF action failed",
      description: actions.error,
      type: "error",
    });
  }, [actions.error]);

  const target = sync && current ? sync.target : null;
  const revealTarget = useStableCallback(() => {
    const size = target && shown?.sizes[target.page - 1];
    if (target && size)
      goToPoint(
        target.page,
        {
          x: (target.x + target.width / 2) / size.width,
          y: (target.y + target.height / 2) / size.height,
        },
        { align: "center" },
      );
  });
  useEffect(() => {
    if (target && pages) revealTarget();
  }, [target, pages, revealTarget]);
  const syncRef = useRef(sync);
  syncRef.current = sync;
  const reveal = useStableCallback((page: number, x: number, y: number) => {
    if (!sync || sync.stale) return false;
    const active = sync;
    void active.index.inverse(page, x, y).then((location) => {
      if (syncRef.current?.index.key !== active.index.key || !location) return;
      active.reveal(location.path, location.line);
    });
    return true;
  });

  const search = usePdfSearch({
    pdf: shown?.pdf,
    open: searchOpen,
    onShow: (match) => goToPoint(match.page, match, { align: "nearest" }),
  });
  const preview = useRef<HTMLElement>(null);
  function openSearch() {
    setSearchOpen(true);
    setSearchFocus((value) => value + 1);
  }

  useAppShortcut("pdfSearch", openSearch, { target: preview });

  return (
    <section
      ref={preview}
      aria-label="PDF preview"
      className="bg-background flex h-full min-h-0 min-w-0 flex-col"
    >
      <PdfToolbar
        title={filename}
        ready={!!front}
        current={visible.current}
        view={view}
        actions={actions}
        searching={searchOpen}
        onSearch={openSearch}
      />
      {searchOpen && (
        <PdfSearch
          search={search}
          focusRequest={searchFocus}
          onClose={() => {
            setSearchOpen(false);
            viewport.current?.focus();
          }}
        />
      )}
      {printing && (
        <div className="text-muted-foreground flex items-center gap-2 border-b px-3 py-1 text-xs">
          <p role="status" className="min-w-0 flex-1 tabular-nums">
            Preparing page {printing.page} of {printing.of} to print…
          </p>
          <Button variant="ghost" size="xs" onClick={actions.cancelPrint}>
            Cancel
          </Button>
        </div>
      )}
      <div
        ref={viewport}
        tabIndex={0}
        role="group"
        aria-label="PDF pages"
        data-pdf-mode={pdfMode}
        data-pdf-dark={
          pdfMode === "match" && mode === "dark" ? "true" : undefined
        }
        data-synctex={sync && !sync.stale && current ? "ready" : undefined}
        onScroll={view.scrolled}
        // Holding the jump modifier over the pages likely precedes a jump.
        onPointerMove={(event) => {
          if ((event.metaKey || event.ctrlKey) && sync && !sync.index.ready)
            sync.index.prefetch();
        }}
        className="focus-visible:ring-ring/50 grid min-h-0 flex-1 overflow-auto outline-none [overflow-anchor:none] focus-visible:ring-2 focus-visible:ring-inset data-[pdf-mode=match]:bg-(--pdf-surround) data-[pdf-mode=original]:bg-(--pdf-original-surround) data-[pdf-mode=original]:text-(--pdf-original-foreground) data-[pdf-mode=original]:[--foreground:var(--pdf-original-foreground)] data-[pdf-mode=original]:[--muted-foreground:var(--pdf-original-foreground)] data-[pdf-dark=true]:[&_.react-pdf__Page]:bg-[#1a1a1a]! data-[pdf-dark=true]:[&_.react-pdf__Page__canvas]:[transform:translateZ(0)] data-[pdf-dark=true]:[&_.react-pdf__Page__canvas]:[filter:invert(0.9)_hue-rotate(180deg)] [&_mark]:bg-(--pdf-mark) [&_mark]:text-transparent [&_mark[data-current]]:bg-(--pdf-mark-current)"
      >
        {versions.map((version) => {
          const isFront = version.id === front?.id;
          const behind = !!front && !isFront;
          const cancelled =
            password?.phase === "cancelled" && password.version === version.id;
          return (
            <PdfVersion
              key={version.id}
              version={version}
              behind={behind}
              onLoad={documents.load}
              onFail={documents.fail}
              onPassword={documents.askPassword}
              onLink={view.followLink}
              onRetry={documents.retry}
              onEnterPassword={cancelled ? password.ask : undefined}
              layout={isFront ? view.layout : undefined}
              // A version loading behind draws only the pages that will show
              // when it swaps in: pdf.js renders one page at a time, so a page
              // above the view would delay the swap. The rest draws in front.
              first={behind ? visible.first : Math.max(0, visible.first - 1)}
              last={behind ? visible.last : visible.last + 1}
              scale={view.scale}
              drawnScale={view.drawnScale}
              rotation={view.rotation}
              target={isFront ? target : null}
              marks={isFront ? search.byPage : undefined}
              currentMatch={search.current}
              onReveal={sync && current && isFront ? reveal : undefined}
              onRendered={documents.drawn}
              onRenderFailed={documents.drawFailed}
            />
          );
        })}
      </div>
      {password?.phase === "asking" && (
        <PdfPassword
          key={password.version}
          filename={filename}
          incorrect={password.incorrect}
          onSubmit={password.submit}
          onCancel={password.cancel}
        />
      )}
    </section>
  );
}
