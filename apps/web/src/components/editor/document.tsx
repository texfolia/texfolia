import { Button } from "@ui-sdk/solid/button";
import { createEffect, createSignal, lazy, Loading, Show } from "solid-js";

import {
  SourceEditor,
  type SourceReveal,
} from "#/components/editor/source-editor";
import type { CollaborativeFile } from "#/lib/collaboration/file";
import type { FileDiagnostic } from "#/lib/editor/latex/analysis/analysis";
import type { CommentSelection } from "#/lib/projects/comments";
import type { WorkspaceProject } from "#/lib/projects/load";
import type { AccountSettingsStore } from "#/lib/settings/settings.functions";

const VisualEditor = lazy(() => import("#/components/editor/visual-editor"));

export function ProjectDocument(props: {
  file: CollaborativeFile;
  path: string;
  preferences: AccountSettingsStore;
  markdown: boolean;
  onError: (message: string) => void;
  onComment?: (selection: Omit<CommentSelection, "nodeId">) => void;
  reveal?: SourceReveal;
  onLocate?: (line: number) => void;
  toolchain: WorkspaceProject["toolchain"];
  problems: readonly FileDiagnostic[];
}) {
  const [visual, setVisual] = createSignal(false);
  const supportsVisualEditing =
    props.markdown || /\.(?:tex|ltx)$/.test(props.path);
  createEffect(
    () => props.reveal,
    (anchor) => {
      if (anchor) setVisual(false);
    },
  );

  return (
    <div class="flex h-full min-h-0 flex-col">
      <Show when={supportsVisualEditing}>
        <div class="border-divider border-b p-2">
          <Button
            class="secondary"
            onClick={() => setVisual((value) => !value)}
          >
            {visual() ? "Source mode" : "Visual mode"}
          </Button>
        </div>
      </Show>
      <Loading fallback={<p class="p-4">Opening visual mode…</p>}>
        <Show
          when={visual()}
          fallback={
            <div class="min-h-0 flex-1">
              <SourceEditor
                file={props.file}
                path={props.path}
                preferences={props.preferences}
                onError={props.onError}
                onComment={props.onComment}
                reveal={props.reveal}
                onLocate={props.onLocate}
                toolchain={props.toolchain}
                problems={props.problems}
              />
            </div>
          }
        >
          <VisualEditor
            file={props.file}
            path={props.path}
            markdown={props.markdown}
            onError={props.onError}
          />
        </Show>
      </Loading>
    </div>
  );
}
