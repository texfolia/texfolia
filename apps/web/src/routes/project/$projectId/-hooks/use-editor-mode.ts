import { useCallback, useState } from "react";

export type EditorMode = "source" | "visual";

const modeKey = (projectId: string, id: string) =>
  `texfolia:editor-mode:${projectId}:${id}`;

/**
 * Source or visual mode for one file, remembered in this browser. Source is
 * the default; files without a visual mode have none (null).
 */
export function useEditorMode(
  projectId: string,
  id: string,
  available: boolean,
): [EditorMode | null, (mode: EditorMode) => void] {
  const [mode, setMode] = useState<EditorMode>(() => {
    try {
      return localStorage.getItem(modeKey(projectId, id)) === "visual"
        ? "visual"
        : "source";
    } catch {
      return "source";
    }
  });
  const choose = useCallback(
    (next: EditorMode) => {
      setMode(next);
      try {
        if (next === "visual")
          localStorage.setItem(modeKey(projectId, id), next);
        else localStorage.removeItem(modeKey(projectId, id));
      } catch {
        // Not remembered, which is fine.
      }
    },
    [projectId, id],
  );
  return [available ? mode : null, choose];
}
