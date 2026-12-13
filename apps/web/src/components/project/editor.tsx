import { Button } from "@ui-sdk/solid/button";
import { createEffect, createSignal, lazy, Loading, Show } from "solid-js";

import {
  SourceEditor,
  type SourceReveal,
} from "#/components/project/source-editor";
import type { CollaborativeFile } from "#/features/collaboration/file";
import type { FileDiagnostic } from "#/features/editor/latex/analysis/analysis";
import type { CommentSelection } from "#/features/projects/comments";
import type { WorkspaceProject } from "#/features/projects/load";
import type { AccountSettingsStore } from "#/features/settings/settings.functions";

const VisualEditor = lazy(() => import("#/components/project/visual-editor"));

export function Editor(props: {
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
  const supportsVisualEditing = () => props.markdown;

  createEffect(
    () => props.reveal,
    (anchor) => {
      if (anchor) setVisual(false);
    },
  );

  return (
    <div class="flex min-h-0 flex-1 flex-col gap-2">
      <Show when={supportsVisualEditing()}>
        <div class="flex gap-1.5">
          <Button
            aria-pressed={!visual() ? "true" : "false"}
            onClick={() => setVisual(false)}
          >
            Source
          </Button>
          <Button
            aria-pressed={visual() ? "true" : "false"}
            onClick={() => setVisual(true)}
          >
            Visual
          </Button>
        </div>
      </Show>
      <Show
        when={visual() && supportsVisualEditing()}
        fallback={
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
        }
      >
        <Loading fallback={<p>Loading visual editor…</p>}>
          <VisualEditor
            file={props.file}
            path={props.path}
            onError={props.onError}
          />
        </Loading>
      </Show>
    </div>
  );
}
