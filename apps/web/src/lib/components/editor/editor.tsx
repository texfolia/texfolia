import {
  type QueryClient,
  queryOptions,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { initLint } from "@texfolia/lint";
import { type ReactNode, Suspense, useEffect, useRef, useState } from "react";

import { lazyPart } from "#lib/components/lazy-part.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import * as SegmentedControl from "#lib/components/ui/segmented-control.tsx";
import {
  type CollabSession,
  createCollabSession,
  cursorOf,
} from "#lib/editor/collab-session.ts";
import { loadMathRenderer } from "#lib/editor/math/renderer.ts";
import { visualModeFor } from "#lib/editor/rich-text/visual-mode.ts";

import {
  CodeEditor,
  type CodeEditorProps,
  OpeningText,
  type SourceSelectionHandle,
} from "./code-editor.tsx";

// Math that renders later than the text around it would push that text down.
const VisualEditor = lazyPart(() =>
  Promise.all([
    import("./visual-editor.tsx"),
    loadMathRenderer()
      .then(() =>
        Promise.all([
          document.fonts.load("1em KaTeX_Main"),
          document.fonts.load("italic 1em KaTeX_Math"),
        ]),
      )
      .catch(() => null),
  ]).then(([editor]) => editor.VisualEditor),
);

/** The LaTeX parser is WebAssembly, which loads on first use. */
const parserQuery = queryOptions({
  queryKey: ["latex-parser"],
  queryFn: () => initLint().then(() => true),
  staleTime: Infinity,
  retry: false,
});

/** Loads what visual mode needs, so that it opens at once. */
export function preloadVisualEditor(queryClient: QueryClient) {
  VisualEditor.preload();
  void queryClient.prefetchQuery(parserQuery);
}

/** What an editor is waiting for, over the text instead of above it. */
export function EditorStatus({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-14 z-20 flex justify-center px-3">
      <p
        role="status"
        className="bg-popover text-muted-foreground ring-border rounded-md px-2.5 py-1 text-xs shadow-md ring-1 transition-opacity delay-300 duration-200 starting:opacity-0"
      >
        {children}
      </p>
    </div>
  );
}

interface EditorProps extends Omit<
  CodeEditorProps,
  "ref" | "session" | "initialSelection" | "openedAt"
> {
  projectId: string;
  nodeId: string;
  /** Shows until the live document has loaded. */
  content: string;
  clientId: string;
  userId: string;
  userName: string;
  /** The tab whose cursor stays in view. */
  followingId: string | null;
  /** Called when this person moves in the file themselves. */
  onTakeOver: () => void;
  resolveImage: (path: string) => string | undefined;
  onChange: (content: string, isLocal: boolean) => void;
  onResolveDraft: (keep: "draft" | "saved") => void;
  onOpen: (session: CollabSession) => void;
  /** Takes over the session, which may still have edits to deliver. */
  onClose: (session: CollabSession) => void;
  onPendingChange: (pending: boolean) => void;
}

/** A file's live document, edited as source or visually. */
export function Editor(props: EditorProps) {
  const { projectId, nodeId, content, resolveImage } = props;
  const { clientId, userId, userName, followingId, onTakeOver } = props;
  const { onChange, onResolveDraft } = props;
  const { onOpen, onClose, onPendingChange, ...source } = props;
  const { filename, readOnly } = source;

  const [session, setSession] = useState<CollabSession>();
  const [draftConflict, setDraftConflict] = useState(false);
  const [mode, setMode] = useState<"source" | "visual">("source");
  const [initialSelection, setInitialSelection] =
    useState<CodeEditorProps["initialSelection"]>();
  const selection = useRef<SourceSelectionHandle>(null);
  const openedAt: CodeEditorProps["openedAt"] = useRef(null);

  const visualMode = visualModeFor(filename);
  const isVisual = visualMode !== null && mode === "visual";
  const queryClient = useQueryClient();
  const parser = useQuery({
    ...parserQuery,
    enabled: isVisual && visualMode === "latex",
  });

  const latest = useRef({ onChange, onPendingChange });
  useEffect(() => {
    latest.current = { onChange, onPendingChange };
  });

  useEffect(() => {
    const opened = createCollabSession({
      projectId,
      nodeId,
      clientId,
      userId,
      userName,
      onReady: () => setSession(opened),
      onDraftConflict: setDraftConflict,
      onTextChange: (text, isLocal) => latest.current.onChange(text, isLocal),
      onPendingChange: (pending) => latest.current.onPendingChange(pending),
    });
    onOpen(opened);
    return () => {
      setSession(undefined);
      onClose(opened);
    };
  }, [projectId, nodeId, clientId, userId, userName, onOpen, onClose]);

  useEffect(() => {
    if (!session || !followingId) return;
    const { awareness } = session;
    const follow = () => {
      const cursor = cursorOf(session, followingId);
      if (cursor !== undefined) selection.current?.scrollTo(cursor);
    };
    follow();
    awareness.on("change", follow);
    return () => awareness.off("change", follow);
  }, [session, followingId]);

  const opening = <EditorStatus>Opening the visual editor…</EditorStatus>;

  return (
    <div
      className="group/editor relative flex h-full min-h-0 w-full flex-col overflow-hidden"
      // The mode switch shows now, so visual mode may be next.
      onPointerEnter={() => visualMode && preloadVisualEditor(queryClient)}
      onFocus={() => visualMode && preloadVisualEditor(queryClient)}
    >
      {draftConflict && (
        <div
          className="text-foreground flex shrink-0 flex-wrap items-center gap-2 px-4 py-2 text-sm"
          role="alert"
        >
          <p className="min-w-0 flex-1">
            The saved revision changed while this file had unsaved edits. Your
            live draft is still open.
          </p>
          {!readOnly && (
            <>
              <Button size="sm" onClick={() => onResolveDraft("draft")}>
                Keep live draft
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onResolveDraft("saved")}
              >
                Use saved revision
              </Button>
            </>
          )}
        </div>
      )}
      <div
        className="contents"
        onKeyDownCapture={onTakeOver}
        onPointerDownCapture={onTakeOver}
        onTouchMoveCapture={onTakeOver}
        onWheelCapture={onTakeOver}
      >
        {!session ? (
          <div className="h-full min-h-0" aria-busy="true">
            <OpeningText
              filename={filename}
              content={content}
              settings={source.settings}
              place={openedAt}
            />
            <EditorStatus>Connecting to the collaborative editor…</EditorStatus>
          </div>
        ) : !isVisual ? (
          <CodeEditor
            {...source}
            ref={selection}
            session={session}
            initialSelection={initialSelection}
            openedAt={openedAt}
          />
        ) : visualMode === "latex" && parser.isError ? (
          <p className="text-destructive p-4 text-sm" role="alert">
            The visual editor could not load. Check your connection, then try
            again from Source.
          </p>
        ) : visualMode === "latex" && !parser.data ? (
          opening
        ) : (
          <Suspense fallback={opening}>
            <VisualEditor
              {...source}
              ref={selection}
              mode={visualMode}
              session={session}
              initialSelection={initialSelection}
              resolveImage={resolveImage}
            />
          </Suspense>
        )}
      </div>

      {visualMode && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center opacity-0 transition-opacity duration-150 group-focus-within/editor:opacity-100 group-hover/editor:opacity-100 [@media(hover:none)]:opacity-100">
          <div className="bg-popover/95 ring-border pointer-events-auto rounded-lg p-0.5 shadow-md ring-1 backdrop-blur-sm">
            <SegmentedControl.Root
              aria-label="Editor mode"
              value={mode}
              onValueChange={(value) => {
                if (value !== "source" && value !== "visual") return;
                setInitialSelection(selection.current?.sourceSelection());
                session?.undoManager.stopCapturing();
                setMode(value);
              }}
            >
              <SegmentedControl.Item value="source">
                Source
              </SegmentedControl.Item>
              <SegmentedControl.Item value="visual">
                Visual
              </SegmentedControl.Item>
            </SegmentedControl.Root>
          </div>
        </div>
      )}
    </div>
  );
}
