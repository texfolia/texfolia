import type { CompletionSource } from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { createSignal, lazy, Loading, Show } from "solid-js";

import { SkeletonLines } from "~/components/ui/skeleton";
import type { MemberProject } from "~/data/load-project";
import type { CollaborativeFile } from "~/lib/collaboration/file";
import type { FileProfile } from "~/lib/editor/file-profile";
import type { FileDiagnostic } from "~/lib/editor/latex/analysis/analysis";
import { visualModeFor } from "~/lib/editor/rich-text/visual-mode";
import type { EditorAnnotations } from "~/lib/editor/source-annotations";
import type { AccountSettingsStore } from "~/lib/settings/settings.functions";

import type { EditorActionProps } from "./editor-actions";
import { SourceEditor, type SourceReveal } from "./source-editor";

const VisualEditor = lazy(() => import("./visual-editor"));

export function Editor(
  props: EditorActionProps & {
    file: CollaborativeFile;
    savedText?: string;
    path: string;
    profile: FileProfile;
    completion: CompletionSource;
    publishSyntax: (items: FileDiagnostic[] | undefined) => void;
    preferences: AccountSettingsStore;
    onError: (message: string) => void;
    reveal?: SourceReveal;
    onLocate?: (line: number) => void;
    onActivate?: (view: EditorView) => void;
    toolchain: MemberProject["toolchain"];
    problems: readonly FileDiagnostic[];
    annotations?: EditorAnnotations;
  },
) {
  const [visual, setVisual] = createSignal(false);
  const mode = () => visualModeFor(props.path);

  return (
    <div class="group/editor relative flex min-h-0 flex-1 flex-col [&_.cm-content]:pb-16">
      <Show
        when={visual() && mode()}
        fallback={
          <SourceEditor
            savedText={props.savedText}
            profile={props.profile}
            completion={props.completion}
            publishSyntax={props.publishSyntax}
            file={props.file}
            path={props.path}
            preferences={props.preferences}
            onError={props.onError}
            reveal={props.reveal}
            onLocate={props.onLocate}
            onActivate={props.onActivate}
            toolchain={props.toolchain}
            problems={props.problems}
            annotations={props.annotations}
            registerActions={props.registerActions}
            onReview={props.onReview}
          />
        }
      >
        {(activeMode) => (
          <Loading
            fallback={
              <div class="min-h-0 flex-1 overflow-hidden px-6 py-5 text-sm">
                <div class="mx-auto max-w-3xl">
                  <SkeletonLines visual />
                </div>
              </div>
            }
          >
            <VisualEditor
              file={props.file}
              path={props.path}
              mode={activeMode()}
              reveal={props.reveal}
              onError={props.onError}
              onLocate={props.onLocate}
              annotations={props.annotations}
              registerActions={props.registerActions}
              onReview={props.onReview}
            />
          </Loading>
        )}
      </Show>
      <Show when={mode()}>
        <div class="border-border bg-popover text-popover-foreground pointer-events-none absolute inset-x-2 bottom-3 z-10 mx-auto flex w-fit max-w-[calc(100%-1rem)] flex-wrap items-center justify-center gap-1 rounded-xl border px-1.5 py-1 opacity-0 shadow-md transition-opacity group-focus-within/editor:pointer-events-auto group-focus-within/editor:opacity-100 group-hover/editor:pointer-events-auto group-hover/editor:opacity-100 motion-reduce:transition-none [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100">
          <SegmentedControl
            aria-label="Editor view"
            value={visual() ? "visual" : "source"}
            onValueChange={(next) => {
              if (next) setVisual(next === "visual");
            }}
          >
            <SegmentedControlIndicator />
            <SegmentedControlItem value="source">Source</SegmentedControlItem>
            <SegmentedControlItem value="visual">Visual</SegmentedControlItem>
          </SegmentedControl>
        </div>
      </Show>
    </div>
  );
}
