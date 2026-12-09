import {
  isLatexFilename,
  languageForFilename,
} from "@texfolia/codemirror-lang-latex";
import CodeMirror, { EditorState } from "@uiw/react-codemirror";
import { cn } from "cn";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import type { CollaborationConnection } from "#/lib/collaboration/connection";
import { CollaborativeFile } from "#/lib/collaboration/file";
import { markdownSupport } from "#/lib/editor/markdown";
import { cachedLatexMacros, mathPreview } from "#/lib/editor/math/preview";
import { editorTheme } from "#/lib/editor/themes/theme-extensions";
import { extensionOf } from "#/lib/storage";
import { useTheme } from "#/lib/theme/theme-provider";

import type { GuestNode } from "./guest-workspace";

export function GuestText({
  projectId,
  connection,
  node,
}: {
  projectId: string;
  connection: CollaborationConnection;
  node: GuestNode;
}) {
  const theme = editorTheme(useTheme((state) => state.theme));
  const [value, setValue] = useState("");
  // Follow live edits through the collaboration room, read-only.
  const [file] = useState(
    () =>
      new CollaborativeFile({
        projectId,
        connection,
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
  const extensions = useMemo(() => {
    const extension = extensionOf(node.name);
    const texSupport = languageForFilename(node.name, {
      enableAutocomplete: false,
    });
    const language = texSupport
      ? [texSupport]
      : extension === "md"
        ? [markdownSupport()]
        : [];
    const preview = isLatex
      ? [mathPreview({ getMacros: cachedLatexMacros(() => valueRef.current) })]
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
