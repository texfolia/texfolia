import type { CompletionSource } from "@codemirror/autocomplete";
import { createEffect, createSignal, lazy, Loading, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import type { CollaborativeFile } from "~/features/collaboration/file";
import type { FileDiagnostic } from "~/features/editor/latex/analysis/analysis";
import {
  SourceEditor,
  type SourceReveal,
} from "~/features/editor/source-editor";
import type { CommentSelection } from "~/features/projects/comments";
import type { MemberProject } from "~/features/projects/load";
import type { AccountSettingsStore } from "~/features/settings/settings.functions";

import type { FileProfile } from "./file-profile";

const VisualEditor = lazy(() => import("~/features/editor/visual-editor"));

export function Editor(props: {
  file: CollaborativeFile;
  savedText?: string;
  path: string;
  profile: FileProfile;
  completion: CompletionSource;
  onProblems: () => void;
  publishSyntax: (items: FileDiagnostic[] | undefined) => void;
  preferences: AccountSettingsStore;
  onError: (message: string) => void;
  onComment?: (selection: Omit<CommentSelection, "nodeId">) => void;
  reveal?: SourceReveal;
  onLocate?: (line: number) => void;
  toolchain: MemberProject["toolchain"];
  problems: readonly FileDiagnostic[];
}) {
  const [visual, setVisual] = createSignal(false);
  const supportsVisualEditing = () => props.profile.markdown;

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
            variant="outline"
            aria-pressed={!visual() ? "true" : "false"}
            onClick={() => setVisual(false)}
          >
            Source
          </Button>
          <Button
            variant="outline"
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
            savedText={props.savedText}
            profile={props.profile}
            completion={props.completion}
            onProblems={props.onProblems}
            publishSyntax={props.publishSyntax}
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
