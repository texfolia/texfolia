import {
  Toolbar,
  ToolbarButton as ToolbarButtonPrimitive,
  ToolbarInput,
  ToolbarSeparator,
} from "@ui-sdk/react/toolbar";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Download,
  MoveHorizontal,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  type ComponentProps,
  type ReactElement,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

import { Button } from "#components/ui/button.tsx";
import { Input } from "#components/ui/input.tsx";

import type { PdfPages, PdfTarget, PdfView } from "./pdf-pages.ts";

import styles from "./pdf-viewer.module.css";

export function PdfViewer({
  url,
  downloadName,
  target = null,
  onOpen,
  onLocate,
}: {
  url: string | null;
  downloadName: string;
  /** A place in the document to show and mark. */
  target?: PdfTarget | null;
  onOpen?: () => void;
  onLocate?: (page: number, x: number, y: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const pages = useRef<PdfPages | null>(null);
  const latestTarget = useRef(target);
  const opened = useEffectEvent(() => onOpen?.());
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [finding, setFinding] = useState(false);
  const [{ page, pageCount, fitsWidth, matches }, setView] = useState<PdfView>({
    page: 1,
    pageCount: 0,
    fitsWidth: true,
    matches: null,
  });

  useEffect(() => {
    latestTarget.current = target;
    pages.current?.setTarget(target);
  }, [target]);

  useEffect(() => {
    if (!url) return;
    const replaced = new AbortController();
    const fail = () => setFailed(true);
    void (async () => {
      try {
        const { PdfPages } = await import("./pdf-pages.ts");
        if (replaced.signal.aborted) return;
        if (!pages.current) {
          pages.current = new PdfPages(
            container.current!,
            (change) => setView((view) => ({ ...view, ...change })),
            fail,
          );
          pages.current.setTarget(latestTarget.current);
        }
        await pages.current.open(url, replaced.signal);
        if (replaced.signal.aborted) return;
        setFailed(false);
        opened();
      } catch {
        if (!replaced.signal.aborted) fail();
      }
    })();
    return () => replaced.abort();
  }, [url, attempt]);

  useEffect(
    () => () => {
      pages.current?.close();
      pages.current = null;
    },
    [],
  );

  return (
    <div
      className="bg-secondary flex h-full min-h-0 flex-1 flex-col"
      onKeyDown={(event) => {
        if (!pageCount || event.key !== "f") return;
        if (!event.metaKey && !event.ctrlKey) return;
        event.preventDefault();
        setFinding(true);
      }}
    >
      <Toolbar
        aria-label="PDF tools"
        className="text-muted-foreground flex h-8 shrink-0 items-center gap-px border-b px-1"
      >
        <ToolbarButton
          aria-label="Previous page"
          disabled={page <= 1}
          onClick={() => pages.current?.goToPage(page - 1)}
        >
          <ChevronLeft aria-hidden="true" />
        </ToolbarButton>
        <PageInput
          page={page}
          disabled={!pageCount}
          onJump={(next) => pages.current?.goToPage(next)}
        />
        <output className="text-muted-foreground min-w-[5ch] pe-1 text-xs whitespace-nowrap tabular-nums">
          / {pageCount || "—"}
        </output>
        <ToolbarButton
          aria-label="Next page"
          disabled={page >= pageCount}
          onClick={() => pages.current?.goToPage(page + 1)}
        >
          <ChevronRight aria-hidden="true" />
        </ToolbarButton>
        <ToolbarSeparator className="bg-border mx-1 h-4 w-px shrink-0" />
        <ToolbarButton
          aria-label="Zoom out"
          disabled={!pageCount}
          onClick={() => pages.current?.zoomOut()}
        >
          <ZoomOut aria-hidden="true" />
        </ToolbarButton>
        <ToolbarButton
          aria-label="Zoom in"
          disabled={!pageCount}
          onClick={() => pages.current?.zoomIn()}
        >
          <ZoomIn aria-hidden="true" />
        </ToolbarButton>
        <ToolbarButton
          aria-label="Fit width"
          aria-pressed={fitsWidth}
          className="aria-pressed:bg-muted aria-pressed:text-foreground"
          disabled={!pageCount}
          onClick={() => pages.current?.fitWidth()}
        >
          <MoveHorizontal aria-hidden="true" />
        </ToolbarButton>
        <ToolbarSeparator className="bg-border mx-1 h-4 w-px shrink-0" />
        <ToolbarButton
          aria-label="Find in PDF"
          disabled={!pageCount}
          onClick={() => setFinding(true)}
        >
          <Search aria-hidden="true" />
        </ToolbarButton>
        {url && (
          <ToolbarButton
            render={<a href={url} download={downloadName} />}
            aria-label="Download PDF"
          >
            <Download aria-hidden="true" />
          </ToolbarButton>
        )}
      </Toolbar>
      {finding && (
        <FindBar
          matches={matches}
          onFind={(query, step) => pages.current?.find(query, step)}
          onClose={() => {
            setFinding(false);
            container.current?.focus();
          }}
        />
      )}
      <div className="relative min-h-0 flex-1">
        <div
          ref={container}
          role="region"
          aria-label="PDF pages"
          tabIndex={0}
          className={styles.container}
          onClickCapture={(event) => {
            if (!onLocate || (!event.metaKey && !event.ctrlKey)) return;
            const at = pages.current?.pointAt(event.nativeEvent);
            if (!at) return;
            // Links in the PDF take the same click.
            event.preventDefault();
            event.stopPropagation();
            onLocate(at.page, at.x, at.y);
          }}
        >
          <div className={styles.pages} />
          {/* The first page of an A4 document, which is LaTeX's default here. */}
          {url && !failed && !pageCount && (
            <div
              className="bg-muted absolute inset-x-5 top-0 aspect-[595/842] animate-pulse"
              aria-busy="true"
            />
          )}
        </div>
        {failed ? (
          <div
            role="alert"
            className="bg-secondary absolute inset-0 flex flex-col items-center gap-3 p-8 text-xs"
          >
            <p className="text-destructive">Could not show this PDF.</p>
            <Button
              variant="outline"
              size="xs"
              onClick={() => setAttempt(attempt + 1)}
            >
              Try again
            </Button>
          </div>
        ) : (
          !url && (
            <p className="text-muted-foreground absolute inset-0 p-8 text-center text-xs">
              Compile the project to preview its PDF.
            </p>
          )
        )}
      </div>
    </div>
  );
}

function ToolbarButton({
  render,
  ...props
}: Omit<ComponentProps<typeof ToolbarButtonPrimitive>, "render"> & {
  render?: ReactElement;
}) {
  return (
    <ToolbarButtonPrimitive
      render={<Button variant="ghost" size="icon-sm" render={render} />}
      {...props}
    />
  );
}

/** The page that shows. Typing another number goes there. */
function PageInput({
  page,
  disabled,
  onJump,
}: {
  page: number;
  disabled: boolean;
  onJump: (page: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  function jump() {
    if (draft) onJump(Number.parseInt(draft));
    setDraft(null);
  }
  return (
    <ToolbarInput
      aria-label="Page number"
      inputMode="numeric"
      autoComplete="off"
      disabled={disabled}
      value={draft ?? String(page)}
      className="border-input bg-background focus-visible:border-ring h-5 w-8 rounded-sm border text-center text-xs tabular-nums outline-none"
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={jump}
      onKeyDown={(event) => {
        if (event.key === "Enter") jump();
      }}
    />
  );
}

function FindBar({
  matches,
  onFind,
  onClose,
}: {
  matches: PdfView["matches"];
  onFind: (query: string, step?: "next" | "previous") => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const close = () => {
    onFind("");
    onClose();
  };
  return (
    <div
      role="search"
      aria-label="Find in PDF"
      className="bg-sidebar flex items-center gap-1 border-b p-1.5"
      onKeyDown={(event) => {
        if (event.key === "Escape") close();
      }}
    >
      <Input
        autoFocus
        aria-label="Find"
        placeholder="Find"
        className="min-w-0 flex-1"
        value={query}
        onValueChange={(next) => {
          setQuery(next);
          onFind(next);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter")
            onFind(query, event.shiftKey ? "previous" : "next");
        }}
      />
      <output className="text-muted-foreground min-w-16 px-1 text-center text-xs tabular-nums">
        {query &&
          matches &&
          (matches.total
            ? `${matches.current} of ${matches.total}`
            : "No results")}
      </output>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Previous match"
        onClick={() => onFind(query, "previous")}
      >
        <ArrowUp aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Next match"
        onClick={() => onFind(query, "next")}
      >
        <ArrowDown aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Close find"
        onClick={close}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}
