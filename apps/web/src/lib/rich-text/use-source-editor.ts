import { type Extensions, getSchema } from "@tiptap/core";
import type { EditorProps } from "@tiptap/pm/view";
import { useEditor } from "@tiptap/react";
import { useEffect, useMemo, useState } from "react";

import {
  SourceBinding,
  type SourceFormat,
  type SourceText,
} from "#/lib/rich-text/binding";

/**
 * A Tiptap editor bound to a shared source text, which stays the stored
 * document. Create `extensions` once per file: the editor is rebuilt when
 * they change.
 */
export function useSourceEditor({
  file,
  format,
  extensions,
  readOnly,
  editorProps,
}: {
  file: SourceText;
  format: SourceFormat;
  extensions: Extensions;
  readOnly: boolean;
  editorProps?: EditorProps;
}) {
  // Read once per editor; the binding keeps it current from then on.
  const initial = useMemo(() => {
    const source = file.text.toString();
    return {
      source,
      content: format.parse(source, getSchema(extensions)).toJSON(),
    };
  }, [file, format, extensions]);
  const editor = useEditor(
    {
      extensions,
      content: initial.content,
      editable: !readOnly,
      immediatelyRender: false,
      shouldRerenderOnTransaction: false,
      editorProps,
    },
    [file, extensions],
  );
  const [binding, setBinding] = useState<SourceBinding | null>(null);
  useEffect(() => {
    if (!editor) return;
    const created = new SourceBinding(
      editor,
      file,
      format,
      undefined,
      initial.source,
    );
    setBinding(created);
    return () => {
      created.destroy();
      setBinding(null);
    };
  }, [editor, file, format, initial.source]);
  useEffect(() => {
    if (editor && !editor.isDestroyed && editor.isEditable === readOnly)
      editor.setEditable(!readOnly);
  }, [editor, readOnly]);
  return { editor, binding };
}
