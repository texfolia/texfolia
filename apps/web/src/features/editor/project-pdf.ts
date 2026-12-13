import { createEffect, createMemo, createSignal } from "solid-js";

import type { BuildSnapshot } from "#/features/builds/build-schema";
import {
  buildFileUrl,
  initialSharedPdf,
  sharedPdfFile,
  sharedPdfReducer,
  sharedPdfStep,
  shownPdfBuildId,
  type SharedPdfAction,
} from "#/features/compile/shared-pdf";

export function createProjectPdf(
  projectId: string,
  initialBuild: BuildSnapshot | null,
  compiling: () => boolean,
  onError: (message: string) => void,
) {
  const [build, setBuild] = createSignal(initialBuild);
  const [state, setState] = createSignal(initialSharedPdf);
  const sharedUrl = createMemo(() => {
    const file = sharedPdfFile(build());
    return file ? buildFileUrl(projectId, file) : null;
  });

  function apply(action: SharedPdfAction) {
    setState((previous) => sharedPdfReducer(previous, action));
  }

  createEffect(
    () =>
      sharedPdfStep(state(), {
        build: build(),
        sharedUrl: sharedUrl(),
        compiling: compiling(),
      }),
    (step) => {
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
            const pdf = new File([bytes], "output.pdf", {
              type: "application/pdf",
            });
            apply({ ...step, type: "loaded", pdf });
          })().catch(() => {
            if (!controller.signal.aborted)
              onError("Could not load the shared PDF.");
          });
          return () => controller.abort();
        }
      }
    },
  );

  return {
    build,
    setBuild,
    apply,
    pdf: () => state().pdf,
    buildId: () => shownPdfBuildId(state(), build(), sharedUrl()),
  };
}
