import type { SourceSelectionRange } from "~/lib/editor/source-annotations";
import type { EditorActionId } from "~/lib/projects/shortcuts";

export type EditorAction = {
  run: () => void;
  enabled?: () => boolean;
  pressed?: () => boolean;
};

export type EditorActions = Partial<Record<EditorActionId, EditorAction>>;
export type RegisterEditorActions = (actions: EditorActions) => () => void;

export type EditorActionProps = {
  registerActions?: RegisterEditorActions;
  onReview?: (
    kind: "comment" | "suggestion",
    selection?: SourceSelectionRange,
  ) => void;
};
