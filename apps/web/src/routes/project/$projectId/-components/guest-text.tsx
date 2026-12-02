import {
  isLatexFilename,
  languageForFilename,
} from "@texfolia/codemirror-lang-latex";
import { cn } from "cn";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { CodeEditor } from "#/components/editor/code-editor";
import { CollaborativeFile } from "#/lib/collaboration/browser";
import { markdownSupport } from "#/lib/editor/markdown";
import { cachedLatexMacros, mathPreview } from "#/lib/editor/math/preview";
import { editorTheme } from "#/lib/editor/themes/theme-extensions";
import { extensionOf } from "#/lib/storage";
import { useTheme } from "#/providers/theme-provider";

import type { GuestNode } from "./guest-workspace";

export function GuestText({
  projectId,
  node,
}: {
  projectId: string;
  node: GuestNode;
}) {
  const theme = editorTheme(useTheme((state) => state.theme));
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
  const valueRef = useRef(value);
  valueRef.current = value;
  const extensions = useMemo(() => {
    const latex = languageForFilename(node.name, {
      enableAutocomplete: false,
      enableLinting: false,
    });
    const language = latex
      ? [latex]
      : extensionOf(node.name) === "md"
        ? [markdownSupport()]
        : [];
    const preview = isLatexFilename(node.name)
      ? [mathPreview({ getMacros: cachedLatexMacros(() => valueRef.current) })]
      : [];
    return [...language, ...preview];
  }, [node.name]);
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
      <CodeEditor
        value={value}
        readOnly
        theme={theme}
        extensions={extensions}
        aria-label={`${node.name} source, read only`}
      />
    </>
  );
}
