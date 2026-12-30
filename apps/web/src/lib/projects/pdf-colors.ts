import { useSyncExternalStore } from "react";

import { useTheme } from "#lib/editor/themes/theme-context.tsx";

const key = "texfolia:pdf-pages";
const listeners = new Set<() => void>();
/** The choice of this visit, for browsers that block storage. */
let chosen: string | null | undefined;

function read() {
  if (chosen === undefined)
    try {
      chosen = localStorage.getItem(key);
    } catch {
      chosen = null;
    }
  return chosen;
}

function choose(mode: string | null) {
  chosen = mode;
  try {
    if (mode) localStorage.setItem(key, mode);
    else localStorage.removeItem(key);
  } catch {
    // It still holds until the page closes.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  const fromOtherTab = (event: StorageEvent) => {
    if (event.key !== key) return;
    chosen = event.newValue;
    listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", fromOtherTab);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", fromOtherTab);
  };
}

/** Whether PDF pages are dark. They follow the theme until someone chooses. */
export function useDarkPdf() {
  const { mode } = useTheme().theme;
  const dark =
    (useSyncExternalStore(subscribe, read, () => null) ?? mode) === "dark";
  const setDark = (next: boolean) => {
    const wanted = next ? "dark" : "light";
    choose(wanted === mode ? null : wanted);
  };
  return [dark, setDark] as const;
}
