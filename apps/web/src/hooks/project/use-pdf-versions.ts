import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";
import { pdfjs } from "react-pdf";

import { useStableCallback } from "#/hooks/use-stable-callback";
import { reportCompilePreview } from "#/lib/compile/compile-telemetry";
import type { PageSize } from "#/lib/pdf/layout";

// How long a new version may take to draw before it shows anyway.
const replaceDelayMs = 2000;

export type PdfFile = string | File;

/** One version of the document. The next one loads behind the one that shows. */
export type PdfVersion = {
  id: number;
  file: PdfFile;
  ready?: { pdf: PDFDocumentProxy; sizes: PageSize[] };
  error?: string;
};

async function pageSize(
  pdf: PDFDocumentProxy,
  number: number,
): Promise<PageSize> {
  const page = await pdf.getPage(number);
  const { width, height } = page.getViewport({ scale: 1, rotation: 0 });
  return { width, height, rotation: page.rotate };
}

/** Loads each new version of a document behind the one that shows. */
export function usePdfVersions(
  file: PdfFile,
  /** The page indexes that show. */
  visible: { first: number; last: number },
) {
  const [password, setPassword] = useState<{
    version: number;
    incorrect: boolean;
    phase: "asking" | "checking" | "cancelled";
    respond: (password: string) => void;
  }>();
  // The next version of a protected document likely has the same password.
  const lastPassword = useRef<string>(null);
  const measuredPages = useRef(new Map<number, Set<number>>());

  const [versions, setVersions] = useState<PdfVersion[]>(() => [
    { id: 0, file },
  ]);
  const latest = versions.at(-1);
  if (latest?.file !== file) {
    const shown = versions.find((version) => version.ready);
    setVersions([
      ...(shown ? [shown] : []),
      { id: (latest?.id ?? 0) + 1, file },
    ]);
  }
  const front = versions[0]?.ready ? versions[0] : undefined;
  const shown = front?.ready;
  // Until the latest version shows, SyncTeX describes other pages.
  const current = front?.file === file;

  function update(id: number, patch: Partial<PdfVersion>) {
    setVersions((previous) =>
      previous.map((version) =>
        version.id === id ? { ...version, ...patch } : version,
      ),
    );
  }
  /** Shows a version that loaded behind another one. */
  function replace(id: number) {
    setVersions((previous) => {
      const next = previous.find((version) => version.id === id);
      return next?.ready && previous.length > 1 ? [next] : previous;
    });
  }
  function failed(id: number, message: string) {
    setVersions((previous) => {
      const version = previous.find((version) => version.id === id);
      return version ? [{ id, file: version.file, error: message }] : previous;
    });
  }
  const loaded = useStableCallback(
    async (id: number, pdf: PDFDocumentProxy) => {
      // Most pages keep their size in the next version, so a recompile draws
      // at once with the sizes on screen; pages are measured lazily as they
      // enter or approach the viewport.
      const known = shown?.sizes;
      const last = known?.at(-1);
      if (known && last) {
        update(id, {
          ready: {
            pdf,
            sizes: Array.from(
              { length: pdf.numPages },
              (_, index) => known[index] ?? last,
            ),
          },
        });
        return;
      }
      try {
        const first = await pageSize(pdf, 1);
        measuredPages.current.set(id, new Set([1]));
        const guess = Array.from({ length: pdf.numPages }, () => first);
        update(id, { ready: { pdf, sizes: guess } });
      } catch (error) {
        // A version that was replaced meanwhile has nothing left to read.
        console.error("The PDF's pages could not be read", error);
      }
    },
  );

  // Measure visible and nearby pages lazily instead of scanning all 2..N pages
  // up front on every load or recompile. A version loading behind measures
  // only what it draws, and page 1 last: its width sets the fit.
  const { first: firstVisible, last: lastVisible } = visible;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const activeIds = new Set(versions.map((version) => version.id));
    for (const id of measuredPages.current.keys()) {
      if (!activeIds.has(id)) measuredPages.current.delete(id);
    }

    for (const [position, version] of versions.entries()) {
      if (!version.ready) continue;
      const { pdf, sizes } = version.ready;
      const margin = position === 0 ? 1 : 0;
      const measured =
        measuredPages.current.get(version.id) ?? new Set<number>();
      measuredPages.current.set(version.id, measured);
      const end = Math.min(lastVisible + margin, sizes.length - 1);
      const start = Math.min(Math.max(0, firstVisible - margin), end);
      const toMeasure: number[] = [];
      for (const number of [
        ...Array.from({ length: end - start + 1 }, (_, i) => start + i + 1),
        1,
      ]) {
        if (number >= 1 && number <= pdf.numPages && !measured.has(number)) {
          measured.add(number);
          toMeasure.push(number);
        }
      }
      if (!toMeasure.length) continue;
      const versionId = version.id;
      void Promise.all(
        toMeasure.map(async (number) => ({
          index: number - 1,
          size: await pageSize(pdf, number),
        })),
      )
        .then((results) => {
          if (!mounted.current) return;
          setVersions((previous) =>
            previous.map((currentVersion) => {
              if (
                currentVersion.id !== versionId ||
                currentVersion.ready?.pdf !== pdf
              )
                return currentVersion;
              let changed = false;
              const nextSizes = [...currentVersion.ready.sizes];
              for (const { index, size } of results) {
                const existing = nextSizes[index];
                if (
                  !existing ||
                  existing.width !== size.width ||
                  existing.height !== size.height ||
                  existing.rotation !== size.rotation
                ) {
                  nextSizes[index] = size;
                  changed = true;
                }
              }
              return changed
                ? { ...currentVersion, ready: { pdf, sizes: nextSizes } }
                : currentVersion;
            }),
          );
        })
        .catch((error: unknown) => {
          for (const number of toMeasure) measured.delete(number);
          if (mounted.current)
            console.error("A PDF page's size could not be read", error);
        });
    }
  }, [versions, firstVisible, lastVisible]);

  const loadFailed = useStableCallback((id: number, message: string) => {
    reportCompilePreview(file, "preview_failed");
    failed(id, message);
  });
  const passwordNeeded = useStableCallback(
    (id: number, respond: (password: string) => void, reason: number) => {
      const incorrect =
        reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD &&
        // A remembered password is a guess, not the reader's mistake.
        password?.version === id;
      if (reason === pdfjs.PasswordResponses.NEED_PASSWORD) {
        if (lastPassword.current !== null) {
          respond(lastPassword.current);
          return;
        }
      } else lastPassword.current = null;
      setPassword({ version: id, incorrect, phase: "asking", respond });
    },
  );
  const drawnPages = useRef(new Map<number, Set<number>>());
  const rendered = useStableCallback((id: number, page: number) => {
    if (id === latest?.id) reportCompilePreview(file, "rendered");
    if (id === front?.id) return;
    const done = drawnPages.current.get(id) ?? new Set();
    done.add(page);
    drawnPages.current.set(id, done);
    const count =
      versions.find((version) => version.id === id)?.ready?.sizes.length ?? 0;
    for (
      let index = Math.min(visible.first, count - 1);
      index <= Math.min(visible.last, count - 1);
      index++
    )
      if (!done.has(index + 1)) return;
    drawnPages.current.clear();
    replace(id);
  });
  const renderFailed = useStableCallback(() =>
    reportCompilePreview(file, "preview_failed"),
  );
  const retry = useStableCallback((version: PdfVersion) =>
    setVersions([{ id: version.id + 1, file: version.file }]),
  );
  const waiting = versions.length > 1 && latest?.ready ? latest.id : undefined;
  const replaceWaiting = useStableCallback(replace);
  useEffect(() => {
    if (waiting === undefined) return;
    const timer = setTimeout(() => replaceWaiting(waiting), replaceDelayMs);
    return () => clearTimeout(timer);
  }, [waiting, replaceWaiting]);

  const asking = versions.some(({ id }) => id === password?.version)
    ? password
    : undefined;

  return {
    versions,
    front,
    shown,
    /** Whether the latest version shows. */
    current,
    load: loaded,
    fail: loadFailed,
    drawn: rendered,
    drawFailed: renderFailed,
    retry,
    askPassword: passwordNeeded,
    /** The password that is needed, if any. */
    password: asking && {
      version: asking.version,
      incorrect: asking.incorrect,
      phase: asking.phase,
      submit(value: string) {
        lastPassword.current = value;
        setPassword({ ...asking, phase: "checking" });
        asking.respond(value);
      },
      cancel: () => setPassword({ ...asking, phase: "cancelled" }),
      ask: () => setPassword({ ...asking, phase: "asking" }),
    },
  };
}

export type PdfVersions = ReturnType<typeof usePdfVersions>;
