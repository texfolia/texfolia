<script lang="ts">
  import { showPdfInSource } from "#lib/projects/build.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  import FilePreview from "./file-preview.svelte";

  let { workspace, path }: { workspace: ProjectWorkspaceState; path: string } =
    $props();
</script>

<FilePreview
  {path}
  url={workspace.previewBuild?.pdfUrl}
  target={workspace.synctexTarget}
  onLocate={(page, x, y) => showPdfInSource(workspace, page, x, y)}
/>
