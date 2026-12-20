import type { SourceSelectionRange } from "#lib/editor/source-annotations.ts";
import type { EditorActionId } from "#lib/projects/shortcuts.ts";

export type EditorAction = {
  run: () => void;
  enabled?: () => boolean;
  pressed?: () => boolean;
};

export type EditorActions = Partial<Record<EditorActionId, EditorAction>> & {
  insertText?: (text: string) => void;
};
export type RegisterEditorActions = (actions: EditorActions) => () => void;

export type EditorActionProps = {
  registerActions?: RegisterEditorActions;
  onReview?: (
    kind: "comment" | "suggestion",
    selection?: SourceSelectionRange,
  ) => void;
};
