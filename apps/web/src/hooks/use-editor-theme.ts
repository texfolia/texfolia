import { useMemo } from "react";

import { editorTheme } from "#/lib/editor/themes/theme-extensions";
import { useTheme } from "#/providers/theme-provider";

export function useEditorTheme() {
  const theme = useTheme((state) => state.theme);
  return useMemo(() => editorTheme(theme), [theme]);
}
