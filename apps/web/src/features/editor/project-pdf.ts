import { createEffect, createMemo, createSignal } from "solid-js";

import type { BuildSnapshot } from "~/features/builds/build-schema";
import {
  buildFileUrl,
  initialSharedPdf,
  sharedPdfFile,
  sharedPdfReducer,
  sharedPdfStep,
  shownPdfBuildId,
  type SharedPdfAction,
} from "~/features/compile/shared-pdf";

export function createProjectPdf(
  projectId: string,
  initialBuild: BuildSnapshot | null,
  compiling: () => boolean,
  isOpen: (path: string) => boolean,
  onError: (message: string) => void,
) {
  const [build, setBuild] = createSignal(initialBuild);
  const [state, setState] = createSignal(initialSharedPdf);
  const [failedUrl, setFailedUrl] = createSignal<string>();
  const sharedPath = createMemo(() => sharedPdfFile(build())?.path);
  const open = createMemo(() => {
    const path = sharedPath();
    return path && isOpen(path);
  });
  const sharedUrl = createMemo(() => {
    const file = sharedPdfFile(build());
    return file ? buildFileUrl(projectId, file) : null;
  });

  function apply(action: SharedPdfAction) {
    setState((previous) => sharedPdfReducer(previous, action));
  }

  const next = createMemo(() =>
    sharedPdfStep(state(), {
      build: build(),
      sharedUrl: sharedUrl(),
      compiling: compiling(),
    }),
  );
  const path = createMemo(() => {
    const current = state();
    return current.completed && next().kind !== "load"
      ? current.pdf?.name
      : sharedPath();
  });

  createEffect(
    () => {
      const step = next();
      if (step.kind === "load" && !open()) return;
      return step;
    },
    (step) => {
      if (!step) return;
      setFailedUrl(undefined);
      switch (step.kind) {
        case "keep":
          return;
        case "clear":
          apply({ type: "cleared" });
          return;
        case "adopt":
          apply({ ...step, type: "adopted" });
          return;
        case "match":
          apply({ ...step, type: "matched" });
          return;
        case "load": {
          const controller = new AbortController();
          void (async () => {
            const response = await fetch(step.url, {
              signal: controller.signal,
            });
            if (!response.ok) throw new Error("PDF preview is unavailable.");
            const bytes = await response.blob();
            if (!bytes.size)
              throw new Error("The compiler returned an empty PDF.");
            if (controller.signal.aborted) return;
            const pdf = new File(
              [bytes],
              sharedPdfFile(build())?.path ?? "output.pdf",
              {
                type: "application/pdf",
              },
            );
            apply({ ...step, type: "loaded", pdf });
          })().catch(() => {
            if (!controller.signal.aborted) {
              setFailedUrl(step.url);
              onError("Could not load the shared PDF.");
            }
          });
          return () => controller.abort();
        }
      }
    },
  );

  return {
    build,
    path,
    setBuild,
    apply,
    pdf: createMemo(() => {
      if (failedUrl() === sharedUrl()) return undefined;
      const pdf = state().pdf;
      const name = path();
      if (!pdf || !name) return null;
      if (pdf.name === name) return pdf;
      // A renamed build can reuse the previous artifact's identical bytes.
      return state().displayedUrl === sharedUrl()
        ? new File([pdf], name, { type: "application/pdf" })
        : null;
    }),
    buildId: () =>
      next().kind === "load" && !open()
        ? (build()?.artifacts?.id ?? null)
        : shownPdfBuildId(state(), build(), sharedUrl()),
  };
}
