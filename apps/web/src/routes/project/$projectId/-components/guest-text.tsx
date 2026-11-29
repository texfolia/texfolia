import {
  isLatexFilename,
  languageForFilename,
} from "@texfolia/codemirror-lang-latex";
import { extractLatexMacros, type LatexMacroMap } from "@texfolia/editor";
import CodeMirror, { EditorState } from "@uiw/react-codemirror";
import { cn } from "cn";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { useEditorTheme } from "#/hooks/use-editor-theme";
import { CollaborativeFile } from "#/lib/collaboration/browser";
import { markdownSupport } from "#/lib/editor/markdown";
import { mathPreview } from "#/lib/editor/math/preview";
import { extensionOf } from "#/lib/storage/extension";

import type { GuestNode } from "./guest-workspace";

export function GuestText({
  projectId,
  node,
}: {
  projectId: string;
  node: GuestNode;
}) {
  const theme = useEditorTheme();
  const [value, setValue] = useState("");
  // Follow live edits through the collaboration room, read-only.
  const [file] = useState(
    () =>
      new CollaborativeFile({
        projectId,
        nodeId: node.id,
        userId: "share-guest",
        canWrite: false,
        anonymous: true,
        onChange: setValue,
      }),
  );
  useEffect(() => () => file.destroy(), [file]);
  const status = useSyncExternalStore(file.subscribe, file.getStatus);
  const isLatex = isLatexFilename(node.name);
  const valueRef = useRef(value);
  valueRef.current = value;
  const macroCacheRef = useRef<{ source: string; macros: LatexMacroMap }>({
    source: "",
    macros: {},
  });
  const extensions = useMemo(() => {
    const extension = extensionOf(node.name);
    const texSupport = languageForFilename(node.name, {
      enableAutocomplete: false,
      enableLinting: false,
    });
    const language = texSupport
      ? [texSupport]
      : extension === "md"
        ? [markdownSupport()]
        : [];
    const preview = isLatex
      ? [
          mathPreview({
            getMacros: () => {
              const source = valueRef.current;
              if (macroCacheRef.current.source !== source) {
                macroCacheRef.current = {
                  source,
                  macros: extractLatexMacros(source),
                };
              }
              return macroCacheRef.current.macros;
            },
          }),
        ]
      : [];
    return [EditorState.readOnly.of(true), ...language, ...preview];
  }, [node.name, isLatex]);
  if (!status.ready)
    return (
      <p
        role={status.error ? "alert" : "status"}
        className={cn("p-3 text-sm", status.error && "text-destructive")}
      >
        {status.error || "Loading source…"}
      </p>
    );
  return (
    <>
      {status.error && (
        <p role="alert" className="text-destructive border-b px-2 py-1 text-xs">
          {status.error}
        </p>
      )}
      <CodeMirror
        value={value}
        extensions={extensions}
        readOnly
        height="100%"
        theme={theme}
        aria-label={`${node.name} source, read only`}
        className="min-h-0 flex-1 overflow-hidden [&>.cm-editor]:h-full"
      />
    </>
  );
}
