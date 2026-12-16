import type { CompletionSource } from "@codemirror/autocomplete";
import { createEffect, createSignal, lazy, Loading, Show } from "solid-js";

import {
  SourceEditor,
  type SourceReveal,
} from "~/components/editor/source-editor";
import { Button } from "~/components/ui/button";
import type { MemberProject } from "~/data/projects/load";
import type { CollaborativeFile } from "~/lib/collaboration/file";
import type { FileProfile } from "~/lib/editor/file-profile";
import type { FileDiagnostic } from "~/lib/editor/latex/analysis/analysis";
import type { AccountSettingsStore } from "~/lib/settings/settings.functions";

const VisualEditor = lazy(() => import("~/components/editor/visual-editor"));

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
      if (anchor && !supportsVisualEditing()) setVisual(false);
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
            reveal={props.reveal}
            onError={props.onError}
          />
        </Loading>
      </Show>
    </div>
  );
}
