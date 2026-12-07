import { json, jsonParseLinter } from "@codemirror/lang-json";
import { type Diagnostic, linter, lintGutter } from "@codemirror/lint";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@texfolia/ui/components/tabs";
import CodeMirror, { EditorView } from "@uiw/react-codemirror";
import { useEffect, useMemo, useState } from "react";
import { yCollab } from "y-codemirror.next";

import type { CollaborativeFile } from "#/lib/collaboration/file";
import { editorTheme } from "#/lib/editor/themes/theme-extensions";
import {
  type AccountDocumentId,
  accountDocumentIds,
} from "#/lib/settings/account-documents";
import {
  useAccountDocuments,
  useSettings,
} from "#/lib/settings/settings-provider";
import type { DocumentProblem } from "#/lib/settings/settings.schema";
import { useTheme } from "#/lib/theme/theme-provider";

const font = EditorView.theme({
  ".cm-content, .cm-gutters": {
    fontFamily: "var(--font-mono)",
    fontSize: "13px",
  },
});

// Marks each ignored entry at its key, or the whole document.
function problemDiagnostics(
  view: EditorView,
  problems: readonly DocumentProblem[],
): Diagnostic[] {
  const text = view.state.doc.toString();
  return problems.flatMap(({ key, message }) => {
    if (!key) return [];
    const at = text.indexOf(JSON.stringify(key));
    const from = at === -1 ? 0 : at;
    return [
      {
        from,
        to: at === -1 ? 0 : from + JSON.stringify(key).length,
        severity: "warning" as const,
        message: `${message} It is ignored.`,
      },
    ];
  });
}

function DocumentEditor({
  id,
  file,
  problems,
}: {
  id: AccountDocumentId;
  file: CollaborativeFile;
  problems: readonly DocumentProblem[];
}) {
  const theme = editorTheme(useTheme((state) => state.theme));
  // The editor's starting text; the binding keeps it in step after that.
  const [initial, setInitial] = useState<string | null>(() =>
    file.getStatus().ready ? file.text.toString() : null,
  );
  useEffect(() => {
    if (initial !== null) return;
    void file.whenReady().then(() => setInitial(file.text.toString()));
  }, [file, initial]);
  const binding = useMemo(
    () => yCollab(file.text, file.awareness, { undoManager: file.undoManager }),
    [file],
  );
  const lint = useMemo(
    () => [
      lintGutter(),
      linter(jsonParseLinter()),
      linter((view) => problemDiagnostics(view, problems)),
    ],
    [problems],
  );
  const extensions = useMemo(
    () => [json(), font, binding, lint],
    [binding, lint],
  );
  if (initial === null)
    return (
      <p role="status" className="text-muted-foreground text-sm">
        Loading {id}.json…
      </p>
    );
  return (
    <CodeMirror
      aria-label={`${id}.json`}
      value={initial}
      theme={theme}
      extensions={extensions}
      basicSetup={{ history: false }}
      className="overflow-hidden rounded-md border"
      minHeight="16rem"
      maxHeight="28rem"
    />
  );
}

/**
 * settings.json and keybindings.json as text. Edits apply right away and merge
 * with edits on the user's other devices and tabs.
 */
export function SettingsJson() {
  const files = useAccountDocuments();
  const problems = useSettings((state) => state.problems);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="font-medium">Settings as JSON</h3>
        <p className="text-muted-foreground mt-1 text-sm">
          Your settings and keyboard shortcuts, saved to your account. Each file
          lists only what differs from the defaults. Edits here apply right
          away, without Apply, and merge with edits on your other devices.
          Invalid entries are marked and ignored.
        </p>
      </div>
      <Tabs defaultValue="settings">
        <TabsList>
          {accountDocumentIds.map((id) => (
            <TabsTrigger key={id} value={id}>
              {id}.json
            </TabsTrigger>
          ))}
        </TabsList>
        {accountDocumentIds.map((id) => (
          <TabsContent key={id} value={id} className="mt-3">
            {files === null ? (
              <p role="status" className="text-muted-foreground text-sm">
                Loading {id}.json…
              </p>
            ) : files instanceof Error ? (
              <p role="alert" className="text-destructive text-sm">
                {files.message} Reload the page to try again.
              </p>
            ) : (
              <DocumentEditor
                id={id}
                file={files[id]}
                problems={problems[id]}
              />
            )}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
