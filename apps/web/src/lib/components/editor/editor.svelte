<script lang="ts">
  import {
    SegmentedControl,
    SegmentedControlItem,
  } from "@ui-sdk/svelte/segmented-control";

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
    projectAnalysis = null as LatexAnalysis | null,
    projectDiagnostics = [] as FileDiagnostic[],
    reveal = null as { line: number; seq: number } | null,
    onChange,
    onDiagnostics,
    onCursorChange,
    onCollaboratorsChange,
    onSelectAnnotation,
    onLocate,
    onReview,
    onRegisterActions,
  }: {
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
  } = $props();

  const visualMode = $derived(visualModeFor(filename));
  let viewMode = $state<"source" | "visual">("source");
  let codeEditor: CodeEditor | undefined = $state();

  export function insertText(snippet: string) {
    codeEditor?.insertText(snippet);
  }

  export async function formatDocument(): Promise<boolean> {
    return (await codeEditor?.formatDocument()) ?? false;
  }

  export function jumpToLine(line: number) {
    codeEditor?.jumpToLine(line);
  }
</script>

<div
  class="group/editor relative flex h-full min-h-0 w-full flex-col overflow-hidden"
>
  {#if viewMode === "visual" && visualMode}
    <VisualEditor
      mode={visualMode}
      {content}
      {readOnly}
      {onChange}
      {onLocate}
      {onReview}
      {onRegisterActions}
    />
  {:else}
    <CodeEditor
      bind:this={codeEditor}
      {projectId}
      {nodeId}
      {filename}
      initialContent={content}
      {readOnly}
      {vimMode}
      {fontSize}
      {wrapLines}
      {userName}
      {userColor}
      {resolveAnnotations}
      {projectAnalysis}
      {projectDiagnostics}
      {reveal}
      {onChange}
      {onDiagnostics}
      {onCursorChange}
      {onCollaboratorsChange}
      {onSelectAnnotation}
      {onLocate}
      {onReview}
      {onRegisterActions}
    />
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
            if (value === "source" || value === "visual") viewMode = value;
          }}
        >
          <SegmentedControlItem value="source">Source</SegmentedControlItem>
          <SegmentedControlItem value="visual">Visual</SegmentedControlItem>
        </SegmentedControl>
      </div>
    </div>
  {/if}
</div>
