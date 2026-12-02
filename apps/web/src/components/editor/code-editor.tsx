import CodeMirror, {
  EditorView,
  type Extension,
  type ReactCodeMirrorProps,
  type ReactCodeMirrorRef,
} from "@uiw/react-codemirror";
import { cn } from "cn";
import type { Ref } from "react";

/** Colors from the shadcn theme variables, so the editor follows the page. */
export const codeEditorTheme: Extension = EditorView.theme({
  "&": {
    backgroundColor: "var(--background)",
    color: "var(--foreground)",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-content": { caretColor: "var(--foreground)" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--foreground)" },
  ".cm-gutters": {
    backgroundColor: "var(--background)",
    color: "var(--muted-foreground)",
    borderRightColor: "var(--border)",
  },
  ".cm-activeLine, .cm-activeLineGutter": {
    backgroundColor: "color-mix(in oklab, var(--muted) 60%, transparent)",
  },
  "&.cm-focused .cm-selectionBackground, .cm-selectionLayer .cm-selectionBackground, .cm-content ::selection":
    {
      background:
        "color-mix(in oklab, var(--primary) 20%, transparent) !important",
    },
  ".cm-panels, .cm-tooltip": {
    backgroundColor: "var(--popover)",
    color: "var(--popover-foreground)",
    borderColor: "var(--border)",
  },
});

export type CodeEditorProps = Omit<
  ReactCodeMirrorProps,
  "theme" | "extensions" | "height"
> & {
  /** Language support and other CodeMirror extensions. */
  extensions?: Extension[];
  /** Replaces the theme that follows the shadcn color variables. */
  theme?: Extension;
  ref?: Ref<ReactCodeMirrorRef>;
};

/**
 * A CodeMirror 6 editor that fills its container and follows the shadcn
 * theme. Pass a language, such as `@codemirror/lang-markdown`, in `extensions`.
 * Keep `extensions` stable between renders: a new array reconfigures the
 * editor, so put changing parts in compartments.
 */
export function CodeEditor({
  extensions,
  theme = codeEditorTheme,
  className,
  ...props
}: CodeEditorProps) {
  return (
    <CodeMirror
      data-slot="code-editor"
      height="100%"
      theme={theme}
      extensions={extensions}
      className={cn(
        "min-h-0 flex-1 overflow-hidden [&>.cm-editor]:h-full",
        className,
      )}
      {...props}
    />
  );
}
