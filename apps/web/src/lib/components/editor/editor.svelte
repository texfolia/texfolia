<script lang="ts">
  import { initLint } from "@texfolia/lint";
  import {
    SegmentedControl,
    SegmentedControlItem,
  } from "@ui-sdk/svelte/segmented-control";
  import { type ComponentProps, onMount } from "svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    type CollabSession,
    createCollabSession,
  } from "#lib/editor/collab-session.ts";
  import type {
    FileDiagnostic,
    LatexAnalysis,
  } from "#lib/editor/latex/analysis/analysis.ts";
  import { visualModeFor } from "#lib/editor/rich-text/visual-mode.ts";
  import type {
    SourceAnnotationResolver,
    SourceSelectionRange,
  } from "#lib/editor/source-annotations.ts";

  import CodeEditor, { type EditorDiagnostic } from "./code-editor.svelte";
  import type { EditorActions } from "./editor-actions";
  import VisualEditor from "./visual-editor.svelte";

  let {
    projectId,
    nodeId,
    filename,
    content = "",
    readOnly = false,
    vimMode = false,
    fontSize = 13.5,
    wrapLines = true,
    userName = "Collaborator",
    userColor = "#3b82f6",
    resolveAnnotations = null as SourceAnnotationResolver | null,
    projectPaths,
    imageUrls,
    projectAnalysis = null as LatexAnalysis | null,
    projectDiagnostics = [] as FileDiagnostic[],
    equationPreview,
    lintDelay,
    lintRules,
    spelling,
    dictionary,
    onAddWord,
    onNotice,
    reveal = null as { line: number; seq: number } | null,
    onChange,
    onDiagnostics,
    onCursorChange,
    onCollaboratorsChange,
    onSelectAnnotation,
    onLocate,
    onReview,
    onRegisterActions,
    onResolveDraft,
    onOpen,
    onClose,
    onPendingChange,
  }: Pick<
    ComponentProps<typeof CodeEditor>,
    | "equationPreview"
    | "lintDelay"
    | "lintRules"
    | "spelling"
    | "dictionary"
    | "onAddWord"
    | "onNotice"
  > & {
    projectId: string;
    nodeId: string;
    filename: string;
    content?: string;
    readOnly?: boolean;
    vimMode?: boolean;
    fontSize?: number;
    wrapLines?: boolean;
    userName?: string;
    userColor?: string;
    resolveAnnotations?: SourceAnnotationResolver | null;
    imageUrls: ReadonlyMap<string, string>;
    projectPaths: readonly string[];
    projectAnalysis?: LatexAnalysis | null;
    projectDiagnostics?: FileDiagnostic[];
    reveal?: { line: number; seq: number } | null;
    onChange?: (content: string, isLocal?: boolean) => void;
    onDiagnostics?: (diagnostics: EditorDiagnostic[]) => void;
    onCursorChange?: (line: number, col: number) => void;
    onCollaboratorsChange?: (
      collaborators: { name: string; color: string; line?: number }[],
    ) => void;
    onSelectAnnotation?: (id: string) => void;
    onLocate?: (line: number) => void;
    onReview?: (
      kind: "comment" | "suggestion",
      range: SourceSelectionRange,
    ) => void;
    onRegisterActions?: (handlers: EditorActions | null) => void;
    onResolveDraft?: (keep: "draft" | "saved") => void;
    onOpen: (session: CollabSession) => void;
    /** Takes over the session, which may still have edits to deliver. */
    onClose: (session: CollabSession) => void;
    onPendingChange?: (pending: boolean) => void;
  } = $props();

  const visualMode = $derived(visualModeFor(filename));
  let viewMode = $state<"source" | "visual">("source");
  let codeEditor: CodeEditor | undefined = $state();
  let visualEditor: VisualEditor | undefined = $state();
  let session: CollabSession | undefined = $state.raw();
  let synchronized = $state(false);
  let draftConflict = $state(false);
  let initialSelection = $state.raw<{ anchor: number; head: number }>();

  onMount(() => {
    const file = createCollabSession({
      projectId,
      nodeId,
      onReady: () => {
        synchronized = true;
      },
      userId: userName,
      userName,
      color: userColor,
      onDraftConflict: (conflicted) => {
        draftConflict = conflicted;
      },
      onTextChange: (next, local) => onChange?.(next, local),
      onPendingChange,
      onPeersChange: (peers) => onCollaboratorsChange?.(peers),
    });
    session = file;
    onOpen(file);
    return () => onClose(file);
  });

  export function insertText(snippet: string) {
    if (visualEditor) visualEditor.insertText(snippet);
    else codeEditor?.insertText(snippet);
  }

  export async function formatDocument(): Promise<boolean> {
    return (await codeEditor?.formatDocument()) ?? false;
  }

  export function jumpToLine(line: number) {
    if (visualEditor) visualEditor.jumpToLine(line);
    else codeEditor?.jumpToLine(line);
  }
</script>

<div
  class="group/editor relative flex h-full min-h-0 w-full flex-col overflow-hidden"
>
  {#if draftConflict}
    <div
      class="text-foreground flex shrink-0 flex-wrap items-center gap-2 px-4 py-2 text-sm"
      role="alert"
    >
      <p class="min-w-0 flex-1">
        The saved revision changed while this file had unsaved edits. Your live
        draft is still open.
      </p>
      {#if !readOnly && onResolveDraft}
        <Button size="sm" onclick={() => onResolveDraft("draft")}>
          Keep live draft
        </Button>
        <Button
          size="sm"
          variant="outline"
          onclick={() => onResolveDraft("saved")}
        >
          Use saved revision
        </Button>
      {/if}
    </div>
  {/if}
  {#if session && synchronized && viewMode === "visual" && visualMode}
    <!-- The LaTeX parser is WebAssembly, which loads on first use. -->
    {#await visualMode === "latex" ? initLint() : undefined}
      <p class="text-muted-foreground p-4 text-sm" role="status">
        Opening the visual editor…
      </p>
    {:then}
      <VisualEditor
        mode={visualMode}
        bind:this={visualEditor}
        {session}
        {initialSelection}
        resolveImage={(path) => {
          const relative = path.replace(/^\.\//, "");
          const base = filename.slice(0, filename.lastIndexOf("/") + 1);
          return (
            imageUrls.get(relative) ??
            imageUrls.get(base + relative) ??
            [...imageUrls].find(
              ([candidate]) =>
                candidate.replace(/\.[^.]+$/, "") === relative ||
                candidate.replace(/\.[^.]+$/, "") === base + relative,
            )?.[1]
          );
        }}
        {resolveAnnotations}
        {onSelectAnnotation}
        {readOnly}
        {onLocate}
        {onReview}
        {onRegisterActions}
      />
    {:catch}
      <p class="text-destructive p-4 text-sm" role="alert">
        The visual editor could not load. Check your connection, then try again
        from Source.
      </p>
    {/await}
  {:else if session && synchronized}
    <CodeEditor
      bind:this={codeEditor}
      {session}
      {initialSelection}
      {filename}
      {readOnly}
      {vimMode}
      {fontSize}
      {wrapLines}
      {resolveAnnotations}
      {projectPaths}
      {projectAnalysis}
      {projectDiagnostics}
      {equationPreview}
      {lintDelay}
      {lintRules}
      {spelling}
      {dictionary}
      {onAddWord}
      {onNotice}
      {reveal}
      {onDiagnostics}
      {onCursorChange}
      {onSelectAnnotation}
      {onLocate}
      {onReview}
      {onRegisterActions}
    />
  {:else}
    <div
      class="text-muted-foreground flex h-full min-h-0 flex-col gap-2 p-4"
      aria-busy="true"
    >
      <p class="text-sm" role="status">
        Connecting to the collaborative editor…
      </p>
      <pre class="overflow-auto text-xs">{content}</pre>
    </div>
  {/if}

  {#if visualMode}
    <div
      class="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center opacity-0 transition-opacity duration-150 group-focus-within/editor:opacity-100 group-hover/editor:opacity-100 [@media(hover:none)]:opacity-100"
    >
      <div
        class="bg-popover/95 ring-border pointer-events-auto rounded-lg p-0.5 shadow-md ring-1 backdrop-blur-sm"
      >
        <SegmentedControl
          aria-label="Editor mode"
          value={viewMode}
          onValueChange={(value) => {
            if (value !== "source" && value !== "visual") return;
            if (value === viewMode) return;
            initialSelection =
              codeEditor?.sourceSelection() ?? visualEditor?.sourceSelection();
            session?.undoManager.stopCapturing();
            viewMode = value;
          }}
        >
          <SegmentedControlItem value="source">Source</SegmentedControlItem>
          <SegmentedControlItem value="visual">Visual</SegmentedControlItem>
        </SegmentedControl>
      </div>
    </div>
  {/if}
</div>
