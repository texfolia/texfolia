import type { CompletionSource } from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import type { JSX } from "@solidjs/web";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { createEffect, createSignal, lazy, Loading, Show } from "solid-js";

import { SkeletonLines } from "~/components/ui/skeleton";
import type { MemberProject } from "~/data/projects/load";
import type { CollaborativeFile } from "~/lib/collaboration/file";
import type { FileProfile } from "~/lib/editor/file-profile";
import type { FileDiagnostic } from "~/lib/editor/latex/analysis/analysis";
import type {
  EditorAnnotations,
  SourceSelectionRange,
} from "~/lib/editor/source-annotations";
import { visualModeFor } from "~/lib/rich-text/visual-mode";
import type { AccountSettingsStore } from "~/lib/settings/settings.functions";

import { SourceEditor, type SourceReveal } from "./source-editor";

const VisualEditor = lazy(() => import("./visual-editor"));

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
  onActivate?: (view: EditorView) => void;
  onSymbols?: () => void;
  toolchain: MemberProject["toolchain"];
  problems: readonly FileDiagnostic[];
  annotations?: EditorAnnotations;
  renderToolbarExtra?: (
    getSelection: (
      fallbackToBlock: boolean,
    ) => SourceSelectionRange | undefined,
    separator?: boolean,
  ) => JSX.Element;
}) {
  const [visual, setVisual] = createSignal(false);
  const mode = () => visualModeFor(props.path);

  createEffect(
    () => props.reveal,
    (anchor) => {
      if (anchor && !mode()) setVisual(false);
    },
  );

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <Show when={mode()}>
        <div class="border-border bg-chrome flex shrink-0 items-center justify-end border-b px-2 py-1">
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
      <Show
        when={visual() && mode()}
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
            onActivate={props.onActivate}
            onSymbols={props.onSymbols}
            toolchain={props.toolchain}
            problems={props.problems}
            annotations={props.annotations}
            renderToolbarExtra={props.renderToolbarExtra}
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
              renderToolbarExtra={props.renderToolbarExtra}
            />
          </Loading>
        )}
      </Show>
    </div>
  );
}
