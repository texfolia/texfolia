import type { BuildSnapshot } from "@texfolia/contracts";
import { useCallback, useEffect, useEffectEvent, useReducer } from "react";

import { trackCompilePreview } from "#/lib/compile/compile-telemetry";
import {
  buildFileUrl,
  type BuildRef,
  initialSharedPdf,
  pdfSaveState,
  sharedPdfFile,
  sharedPdfReducer,
  sharedPdfStep,
  shownPdfBuildId,
} from "#/lib/compile/shared-pdf";
import { preloadPdfViewer } from "#/routes/project/$projectId/-components/pdf-preload";

/**
 * Follows the project's shared PDF, showing this tab's own builds until the
 * server has stored them. The transitions live in `#/lib/compile` (`shared-pdf`).
 */
export function useSharedPdf({
  projectId,
  build,
  compiling,
  onError,
}: {
  projectId: string;
  build: BuildSnapshot | null;
  compiling: boolean;
  onError: (message: string) => void;
}) {
  const [state, dispatch] = useReducer(sharedPdfReducer, initialSharedPdf);
  const file = sharedPdfFile(build);
  const sharedUrl = file ? buildFileUrl(projectId, file) : null;
  const step = sharedPdfStep(state, { build, sharedUrl, compiling });
  const stepUrl =
    step.kind === "keep" || step.kind === "clear" ? null : step.url;
  const reportError = useEffectEvent(onError);
  const convergedJobId =
    build?.current?.convergenceOf &&
    build.current.status === "succeeded" &&
    build.artifacts?.id === build.current.id
      ? build.current.id
      : null;
  useEffect(() => {
    if (sharedUrl) void preloadPdfViewer().catch(() => {});
  }, [sharedUrl]);

  useEffect(() => {
    if (step.kind === "clear") dispatch({ type: "cleared" });
    if (!stepUrl) return;
    if (step.kind === "adopt") dispatch({ type: "adopted", url: stepUrl });
    if (step.kind !== "load") return;
    const url = stepUrl;
    const controller = new AbortController();
    const startedAt = performance.now();
    void (async () => {
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok)
          throw new Error(
            "Could not load the shared PDF. Recompile to try again.",
          );
        const pdf = new File([await response.blob()], "output.pdf", {
          type: "application/pdf",
        });
        if (!controller.signal.aborted) {
          if (convergedJobId) {
            trackCompilePreview({
              file: pdf,
              statusUrl: `/api/compile/${encodeURIComponent(projectId)}?job=${encodeURIComponent(convergedJobId)}`,
              startedAt,
              lastEditAt: null,
              submissionMs: 0,
              pollingMs: 0,
              downloadMs: performance.now() - startedAt,
              passMode: () => "full",
              converged: () => true,
            });
          }
          dispatch({ type: "loaded", url, pdf });
        }
      } catch (error) {
        if (!controller.signal.aborted)
          reportError(
            error instanceof Error
              ? error.message
              : "Could not load the shared PDF.",
          );
      }
    })();
    return () => controller.abort();
  }, [step.kind, stepUrl, convergedJobId, projectId]);

  const showPreview = useCallback(
    (build: BuildRef, pdf: File) => dispatch({ type: "preview", build, pdf }),
    [],
  );
  const showCompiled = useCallback(
    (build: BuildRef, pdf: File) => dispatch({ type: "compiled", build, pdf }),
    [],
  );
  return {
    pdf: state.pdf,
    /** The build whose SyncTeX sidecar matches the PDF on screen. */
    pdfBuildId: shownPdfBuildId(state, build, sharedUrl),
    pdfSaveState: pdfSaveState(state, build),
    showPreview,
    showCompiled,
  };
}
