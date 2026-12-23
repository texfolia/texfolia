<script lang="ts">
  import Editor from "#lib/components/editor/editor.svelte";
  import {
    compileWhenIdle,
    saveProject,
    showSourceInPdf,
  } from "#lib/projects/build.ts";
  import { resolveDraft } from "#lib/projects/sources.remote.ts";
  import type {
    ProjectWorkspaceState,
    WorkspaceNode,
  } from "#lib/projects/workspace-state.svelte.ts";
  import { remoteErrorMessage } from "#lib/remote-error.ts";
  import { reviewAnnotations } from "#lib/review/editor-annotations.ts";
  import { projectReviews } from "#lib/review/reviews.remote.ts";

  import FilePreview from "./file-preview.svelte";

  let {
    workspace,
    node,
  }: { workspace: ProjectWorkspaceState; node: WorkspaceNode } = $props();

  const reviews = $derived(projectReviews(workspace.projectId));
  const content = $derived(workspace.text(node.id));
  const editor = $derived(workspace.settings.editor);
  const files = $derived(workspace.nodes.filter((n) => n.kind !== "folder"));
  const imageUrls = $derived(
    new Map(
      files
        .filter((file) => /\.(?:png|jpe?g|webp|gif|avif)$/i.test(file.path))
        .map((file) => [
          file.path,
          `/api/sources/${workspace.projectId}/${file.id}`,
        ]),
    ),
  );
</script>

{#if node.kind !== "text"}
  <FilePreview
    path={node.path}
    url="/api/sources/{workspace.projectId}/{node.id}"
  />
{:else if content === undefined}
  <p class="text-muted-foreground p-4 text-sm" role="status">
    Loading {node.name}…
  </p>
{:else}
  <section aria-label="File {node.path}" class="h-full min-h-0">
    <Editor
      collaborative={workspace.collaborative}
      projectId={workspace.projectId}
      nodeId={node.id}
      filename={node.path}
      {content}
      readOnly={!workspace.canWrite}
      vimMode={editor.keymap === "vim"}
      fontSize={editor.fontSize}
      wrapLines={editor.wrapLines}
      userName={workspace.userName}
      resolveAnnotations={reviewAnnotations(
        reviews.current ?? [],
        node.id,
        workspace.selectedAnnotationId,
      )}
      projectPaths={files.map(({ path }) => path)}
      {imageUrls}
      projectAnalysis={workspace.analysis}
      projectDiagnostics={workspace.analysis.problems.filter(
        ({ path }) => path === node.path,
      )}
      reveal={workspace.reveal?.nodeId === node.id ? workspace.reveal : null}
      onChange={(text, isLocal = true) => {
        workspace.edit(node.id, text, isLocal);
        if (isLocal) compileWhenIdle(workspace);
      }}
      onCursorChange={(line, col) => workspace.setCursor(line, col)}
      onDiagnostics={(found) => workspace.setDiagnostics(node.path, found)}
      onCollaboratorsChange={(collaborators) => {
        workspace.collaborators = collaborators;
      }}
      onSelectAnnotation={(id) => {
        workspace.selectedAnnotationId = id;
        workspace.openToolPanel("review");
      }}
      onLocate={(line) => showSourceInPdf(workspace, node.path, line)}
      onReview={(kind, range) => workspace.startReviewDraft(kind, node, range)}
      onResolveDraft={async (keep) => {
        try {
          await resolveDraft({
            projectId: workspace.projectId,
            nodeId: node.id,
            keep,
          });
          await saveProject(workspace);
        } catch (cause) {
          workspace.statusText = remoteErrorMessage(
            cause,
            "Could not resolve the draft",
          );
        }
      }}
      onRegisterActions={(actions) => {
        if (
          !actions ||
          workspace.compact ||
          workspace.layout.activePanelId === node.id
        )
          workspace.editorActions = actions;
      }}
    />
  </section>
{/if}
