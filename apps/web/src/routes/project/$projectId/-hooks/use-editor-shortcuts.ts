import type { EditorView, ReactCodeMirrorRef } from "@uiw/react-codemirror";
import type { RefObject } from "react";

import {
  applyLatexHeading,
  headingCommands,
  toggleLatexCommand,
} from "#/lib/editor/latex/commands";
import { useAppShortcut } from "#/lib/shortcuts/shortcuts-provider";

export function useEditorShortcuts({
  container,
  editor,
  isLatex,
  canFormat,
  readOnly,
  format,
  onOpenPreview,
}: {
  container: RefObject<HTMLDivElement | null>;
  editor: RefObject<ReactCodeMirrorRef | null>;
  isLatex: boolean;
  canFormat: boolean;
  readOnly: boolean;
  format: (view: EditorView) => void;
  onOpenPreview?: () => void;
}) {
  const latexEditable = { target: container, enabled: isLatex && !readOnly };
  const onView = (fn: (view: EditorView) => void) => () => {
    const view = editor.current?.view;
    if (view) fn(view);
  };
  const heading = (level: number) =>
    onView((view) => {
      const command = headingCommands[level];
      if (command !== undefined) applyLatexHeading(command)(view);
    });

  useAppShortcut("markdown", () => onOpenPreview?.(), {
    target: container,
    enabled: !!onOpenPreview,
  });
  useAppShortcut("bold", onView(toggleLatexCommand("textbf")), latexEditable);
  useAppShortcut("italic", onView(toggleLatexCommand("textit")), latexEditable);
  useAppShortcut(
    "underline",
    onView(toggleLatexCommand("underline")),
    latexEditable,
  );
  useAppShortcut("format", onView(format), {
    target: container,
    enabled: canFormat && !readOnly,
  });
  useAppShortcut("heading0", heading(0), latexEditable);
  useAppShortcut("heading1", heading(1), latexEditable);
  useAppShortcut("heading2", heading(2), latexEditable);
  useAppShortcut("heading3", heading(3), latexEditable);
  useAppShortcut("heading4", heading(4), latexEditable);
  useAppShortcut("heading5", heading(5), latexEditable);
  useAppShortcut("heading6", heading(6), latexEditable);
}
