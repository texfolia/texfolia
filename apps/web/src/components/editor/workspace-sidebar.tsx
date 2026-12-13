import { Button } from "@ui-sdk/solid/button";
import { For, Show } from "solid-js";

import { ProjectFiles } from "#/components/editor/project-files";
import { scratchpadId } from "#/lib/collaboration/protocol";
import { hasSourcePreview } from "#/lib/storage";
import type { WorkspaceController } from "#/lib/workspace/create-workspace";

export function WorkspaceSidebar(props: { workspace: WorkspaceController }) {
  const ws = props.workspace;
  const canPreviewSelected = () => {
    const id = ws.selected();
    return (
      id === scratchpadId ||
      hasSourcePreview(ws.paths().get(id ?? "") ?? "")
    );
  };

  return (
    <nav
      class="border-border bg-muted/25 flex w-60 shrink-0 flex-col gap-2.5 overflow-y-auto border-r p-3"
      aria-label="Project files"
    >
      <ProjectFiles
        projectId={ws.project.id}
        nodes={ws.nodes()}
        canWrite={ws.canWrite()}
        selected={ws.selected()}
        onOpen={(id) => ws.openFile(id)}
        onRefresh={ws.refreshFiles}
      />
      <div class="border-border flex flex-col gap-1.5 border-t pt-2.5">
        <Button class="secondary" onClick={() => ws.openFile(scratchpadId)}>
          Scratchpad
        </Button>
        <Show when={canPreviewSelected()}>
          <Button
            class="secondary"
            onClick={() => {
              const id = ws.selected();
              if (id) ws.previewSource(id);
            }}
          >
            Preview source
          </Button>
        </Show>
      </div>
      <Show when={ws.preview.build()?.artifacts?.files.length}>
        <details class="border-border border-t pt-2.5 text-sm">
          <summary class="cursor-pointer font-medium">Build outputs</summary>
          <ul class="mt-2 grid gap-1">
            <For each={ws.preview.build()?.artifacts?.files}>
              {(file) => (
                <li>
                  <Button
                    class="secondary max-w-full justify-start text-left break-all"
                    onClick={() => ws.openOutput(file.path)}
                  >
                    {file.path}
                  </Button>
                </li>
              )}
            </For>
          </ul>
        </details>
      </Show>
    </nav>
  );
}
