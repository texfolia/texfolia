import type { BuildSnapshot } from "@texfolia/contracts";
import type { FileDiagnostic } from "@texfolia/latex";
import {
  type RefObject,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";

import { useStableCallback } from "#/hooks/use-stable-callback";
import type {
  CompileMessage,
  CompileReply,
} from "#/lib/collaboration/protocol";
import { requestCompilation } from "#/lib/compile/compile-project";
import { toToolchainDiagnostic } from "#/lib/compile/diagnostics";
import { ProjectBuildEvents } from "#/lib/compile/project-build-events";
import { isCurrentBuild } from "#/lib/compile/shared-pdf";
import { invalidProjectPaths, projectPaths } from "#/lib/projects/paths";
import type { ProjectNode } from "#/lib/projects/project.functions";
import { InvalidSourcePathError } from "#/lib/storage";
import { useProjectBuildEvents } from "#/lib/workspace/project-files-provider";

import { useSharedPdf } from "./use-shared-pdf";

/**
 * Identifies the tree's ids, names, parents and kinds, so edits that leave
 * them alone (such as new source versions) don't count as structure changes.
 */
function structureKey(nodes: readonly ProjectNode[]) {
  return nodes
    .map(
      ({ id, name, parentId, kind }) =>
        `${id}\u0000${name}\u0000${parentId ?? ""}\u0000${kind}`,
    )
    .sort()
    .join("\u0001");
}

export type CompileStatus =
  | "Compiling…"
  | "Finalizing…"
  | "Compile failed"
  | "Out of date"
  | "Up to date"
  | "Not compiled";

export type CompileOptions = {
  clean?: boolean;
  auto?: boolean;
  /** Force full multi-pass convergence even when fast preview is enabled. */
  full?: boolean;
};

// Edits this recent when another build appears may be missing from it.
const missedEditMs = 1000;

/**
 * Tells the server this editor changed the sources, so peers see the shared
 * PDF as out of date. Each edit takes a sequence; a compile claims the next
 * one so the build it starts covers every edit before it.
 *
 * One report marks the shared build stale until another build starts, so
 * edits after the first are reported again only once a new build appears.
 */
function useEditNotifications(
  projectId: string,
  initialBuildId?: string | null,
) {
  const editorId = useRef(crypto.randomUUID());
  const sequence = useRef(0);
  const notified = useRef(0);
  // False from a report until a compile or another build supersedes it.
  const armed = useRef(true);
  // When the last edit that wasn't reported was made.
  const unreportedAt = useRef<number | undefined>(undefined);
  // Identifies the report being sent, so a superseded one stops retrying.
  const attempt = useRef(0);
  const lastBuild = useRef<string | null | undefined>(initialBuildId);
  const closed = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      clearTimeout(timer.current);
    };
  }, [projectId]);
  function send() {
    armed.current = false;
    unreportedAt.current = undefined;
    const current = ++attempt.current;
    clearTimeout(timer.current);
    const post = async () => {
      // The newest edit, which also covers the ones before it.
      const value = sequence.current;
      try {
        const response = await fetch(
          `/api/compile/${encodeURIComponent(projectId)}?changed=1`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              editorId: editorId.current,
              sequence: value,
            }),
            keepalive: true,
          },
        );
        if (!response.ok) throw new Error("Could not report source changes");
        notified.current = Math.max(notified.current, value);
      } catch {
        if (!closed.current && current === attempt.current)
          timer.current = setTimeout(() => void post(), 2000);
      }
    };
    timer.current = setTimeout(() => void post(), 150);
  }
  return {
    editorId: editorId.current,
    /** Whether every edit so far has been reported or compiled. */
    caughtUp: () => notified.current >= sequence.current,
    /** Takes the next sequence for a compile and cancels the pending report. */
    claim() {
      clearTimeout(timer.current);
      attempt.current++;
      armed.current = true;
      unreportedAt.current = undefined;
      return ++sequence.current;
    },
    acknowledge(value: number) {
      notified.current = Math.max(notified.current, value);
    },
    report() {
      ++sequence.current;
      if (armed.current) send();
      else unreportedAt.current = performance.now();
    },
    /**
     * Follows the shared build. Once another build starts, the next edit is
     * reported, and so are edits made just before it, which it may lack.
     */
    observe(snapshot: BuildSnapshot) {
      const build = snapshot.current?.id ?? null;
      const started =
        lastBuild.current !== undefined && lastBuild.current !== build;
      lastBuild.current = build;
      if (!started) return;
      armed.current = true;
      const missed = unreportedAt.current;
      if (missed !== undefined && performance.now() - missed < missedEditMs)
        send();
      else unreportedAt.current = undefined;
    },
  };
}

/**
 * Compiles the project, follows the shared build over a socket, and schedules
 * auto-compiles after editing stops.
 */
export function useCompilation({
  projectId,
  canWrite,
  main,
  nodes,
  revision,
  afterIdle,
  fastPreview,
  initialBuild,
  saveSources,
  saveInProgress,
  sourceFiles,
  requestBuild,
}: {
  projectId: string;
  canWrite: boolean;
  main: string | undefined;
  nodes: ProjectNode[];
  /** The analysis revision, bumped on every source change. */
  revision: RefObject<number>;
  afterIdle: number;
  fastPreview: boolean;
  /** Latest build snapshot returned by `openProject`, before the WS connects. */
  initialBuild?: BuildSnapshot | null;
  /** Saves this tab's files; `afterSent` runs once the saves are sent. */
  saveSources: (afterSent?: () => void) => Promise<boolean>;
  saveInProgress: () => boolean;
  sourceFiles: () => Promise<{ structure: string }>;
  /** Asks the collaboration room to save everything and build. */
  requestBuild: (
    message: CompileMessage,
    signal: AbortSignal,
  ) => Promise<CompileReply | null>;
}) {
  const [build, setBuild] = useState<BuildSnapshot | null>(
    () => initialBuild ?? null,
  );
  const [compiling, setCompiling] = useState(false);
  const [compileError, setCompileError] = useState("");
  const [compileProblems, setCompileProblems] = useState<FileDiagnostic[]>([]);
  const [sourceChanged, setSourceChangedState] = useState(false);
  // Read by edits, which must not render the workspace once it is stale.
  const sourceChangedRef = useRef(sourceChanged);
  const setSourceChanged = (changed: boolean) => {
    sourceChangedRef.current = changed;
    setSourceChangedState(changed);
  };
  const compileProblemsRef = useRef(compileProblems);
  compileProblemsRef.current = compileProblems;
  const compilation = useRef<AbortController | null>(null);
  const buildEvents = useRef<ProjectBuildEvents | null>(null);
  // The newest snapshot, read by compiles that finish after it arrives.
  const latestBuild = useRef<BuildSnapshot | null>(initialBuild ?? null);
  const lastEditAt = useRef<number | null>(null);
  const autoCompileTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  // Set when a usage limit rejects a build; a manual compile resumes.
  const autoCompilePaused = useRef(false);
  const edits = useEditNotifications(
    projectId,
    initialBuild ? (initialBuild.current?.id ?? null) : undefined,
  );
  const shared = useSharedPdf({
    projectId,
    build,
    compiling,
    onError: setCompileError,
  });

  const mainRef = useRef(main);
  mainRef.current = main;
  useEffect(() => {
    if (!canWrite) return;
    const controller = new AbortController();
    // Single best-effort slot pre-warm on workspace open to overlap cold start
    // and cache hydration with editing. No timers or keepalives.
    const mainFile = mainRef.current;
    const query = mainFile
      ? `prewarm=1&mainFile=${encodeURIComponent(mainFile)}`
      : "prewarm=1";
    void fetch(`/api/compile/${encodeURIComponent(projectId)}?${query}`, {
      method: "POST",
      signal: controller.signal,
    }).catch(() => {});
    return () => controller.abort();
  }, [projectId, canWrite]);

  const sharedEvents = useProjectBuildEvents();
  const snapshotArrived = useEffectEvent((snapshot: BuildSnapshot) => {
    latestBuild.current = snapshot;
    edits.observe(snapshot);
    setBuild(snapshot);
    if (!snapshot.stale && edits.caughtUp()) setSourceChanged(false);
  });
  const pdfArrived = useEffectEvent(shared.receivePushed);
  useEffect(() => {
    if (sharedEvents === null) return;
    const events = sharedEvents ?? new ProjectBuildEvents(projectId);
    buildEvents.current = events;
    const unsubscribe = events.subscribe((event) => {
      if (event.kind === "snapshot") snapshotArrived(event.snapshot);
      else if (event.kind === "pdf") pdfArrived(event.pdf);
    });
    return () => {
      unsubscribe();
      if (!sharedEvents) events.close();
      buildEvents.current = null;
      compilation.current?.abort();
    };
  }, [projectId, sharedEvents]);

  // A cheap key for the file tree's shape, recomputed only when nodes change.
  // Another main document makes another PDF.
  const structure = useMemo(
    () => `${main ?? ""}\n${structureKey(nodes)}`,
    [main, nodes],
  );
  const previousStructure = useRef(structure);
  const structureChanged = useEffectEvent(() => {
    setSourceChanged(true);
    edits.report();
  });
  useEffect(() => {
    if (previousStructure.current === structure) return;
    previousStructure.current = structure;
    structureChanged();
  }, [structure]);

  // One trip: this tab's saves, then the compile, on the same socket.
  async function saveAndBuild(
    message: CompileMessage,
    signal: AbortSignal,
  ): Promise<CompileReply | null> {
    const failed = (status: number, error: string): CompileReply => ({
      type: "compile-failed",
      id: message.id,
      status,
      error,
    });
    let reply: Promise<CompileReply | null> | undefined;
    await saveSources(() => {
      reply = requestBuild(message, signal);
      // Read below, once this tab's saves are answered.
      reply.catch(() => {});
    });
    if (!reply)
      return failed(
        409,
        "Sources could not be saved. Your local edits are still cached.",
      );
    let answer;
    try {
      answer = await reply;
    } catch (error) {
      if (signal.aborted) throw error;
      return failed(
        503,
        error instanceof Error
          ? error.message
          : "The compiler could not be reached. Try again.",
      );
    }
    const path =
      answer?.type === "compile-failed" && answer.fileId
        ? projectPaths(nodes).get(answer.fileId)
        : undefined;
    return path && answer?.type === "compile-failed"
      ? { ...answer, error: `Could not save ${path}: ${answer.error}` }
      : answer;
  }

  async function compile(
    cleanOrOptions: boolean | CompileOptions = false,
    autoArg = false,
  ): Promise<File | null> {
    const {
      clean = false,
      auto = false,
      full = false,
    }: CompileOptions = typeof cleanOrOptions === "boolean"
      ? { clean: cleanOrOptions, auto: autoArg }
      : cleanOrOptions;
    const fast = fastPreview && !clean && !full;
    if (!auto) {
      clearTimeout(autoCompileTimer.current);
      autoCompilePaused.current = false;
    }
    const snapshot = revision.current;
    const events = buildEvents.current;
    if (!canWrite) return null;
    if (!main || !events) {
      // The save shortcut still saves where there is nothing to compile.
      await saveSources();
      return null;
    }
    compilation.current?.abort();
    const startedAt = performance.now();
    const editedAt = lastEditAt.current;
    const controller = new AbortController();
    compilation.current = controller;
    setCompiling(true);
    setCompileError("");
    setCompileProblems([]);
    const sequence = edits.claim();
    try {
      const { structure } = await sourceFiles();
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(10 * 60_000),
      ]);
      const result = await requestCompilation({
        projectId,
        events,
        structure,
        submit: (message) => saveAndBuild(message, signal),
        clean,
        fast,
        auto,
        editorVersion: { editorId: edits.editorId, sequence },
        startedAt,
        lastEditAt: editedAt,
        mainFile: main,
        signal,
        onPreview: ({ pdf, jobId, revision }) => {
          const build = { id: jobId, revision };
          if (
            !controller.signal.aborted &&
            isCurrentBuild(latestBuild.current, build)
          )
            shared.showPreview(build, pdf);
        },
      });
      if (controller.signal.aborted) return null;
      if ("pdf" in result) {
        const build = { id: result.jobId, revision: result.revision };
        if (isCurrentBuild(latestBuild.current, build))
          shared.showCompiled(build, result.pdf);
        edits.acknowledge(sequence);
        setSourceChanged(revision.current !== snapshot);
      } else {
        setCompileError(result.error);
        if (result.limited) autoCompilePaused.current = true;
      }
      // The panel stays closed unless the user opens it.
      if (revision.current === snapshot)
        setCompileProblems(
          // The compiler read the whole log and named the project's files. The
          // Problems view lists problems by file and line.
          result.diagnostics.flatMap((compileDiagnostic) => {
            const diagnostic = toToolchainDiagnostic(compileDiagnostic);
            return diagnostic ? [diagnostic] : [];
          }),
        );
      return "pdf" in result ? result.pdf : null;
    } catch (error) {
      if (controller.signal.aborted) return null;
      setCompileError(
        error instanceof DOMException && error.name === "TimeoutError"
          ? "The compile job is taking longer than expected. Try again in a few minutes."
          : error instanceof InvalidSourcePathError
            ? error.message
            : "The compiler could not be reached. Try again.",
      );
      return null;
    } finally {
      if (compilation.current === controller) {
        compilation.current = null;
        setCompiling(false);
      }
    }
  }

  const runAutoCompile = useStableCallback(() => {
    if (
      !afterIdle ||
      !canWrite ||
      !main ||
      autoCompilePaused.current ||
      // Path policy errors persist until files are renamed; don't repeat them.
      invalidProjectPaths(nodes).length
    )
      return;
    if (saveInProgress()) {
      scheduleAutoCompile();
      return;
    }
    void compile(false, true);
  });
  function scheduleAutoCompile() {
    clearTimeout(autoCompileTimer.current);
    if (!afterIdle || !canWrite || autoCompilePaused.current) return;
    autoCompileTimer.current = setTimeout(runAutoCompile, afterIdle * 1000);
  }
  useEffect(() => {
    if (!afterIdle || !canWrite) clearTimeout(autoCompileTimer.current);
  }, [afterIdle, canWrite]);
  useEffect(() => () => clearTimeout(autoCompileTimer.current), []);

  /** Records an edit to a source; `local` edits schedule an auto-compile. */
  function recordEdit(local: boolean | undefined) {
    lastEditAt.current = performance.now();
    // Only the first edit after a build changes state; the rest render nothing.
    if (!sourceChangedRef.current) setSourceChanged(true);
    if (canWrite) edits.report();
    // Only this tab's edits schedule a build; peers compile their own.
    if (local) scheduleAutoCompile();
    if (compileProblemsRef.current.length) {
      compileProblemsRef.current = [];
      setCompileProblems([]);
    }
  }

  const stale = sourceChanged || (build?.stale ?? false);
  const converging = Boolean(
    build?.current?.convergenceOf &&
    (build.current.status === "queued" || build.current.status === "running"),
  );
  const activeNonConvergence =
    (build?.current?.status === "queued" ||
      build?.current?.status === "running") &&
    !converging;
  const status: CompileStatus =
    compiling || activeNonConvergence
      ? "Compiling…"
      : converging
        ? "Finalizing…"
        : compileError || build?.current?.status === "failed"
          ? "Compile failed"
          : stale
            ? "Out of date"
            : shared.pdf
              ? "Up to date"
              : "Not compiled";
  /**
   * Ensures the latest PDF is fully converged (e.g. before final PDF export).
   * If the current artifact is an unconverged fast preview, runs a full build.
   */
  const ensureConverged = useStableCallback(async (): Promise<File | null> => {
    const currentBuild = latestBuild.current;
    const unconverged =
      currentBuild?.artifacts?.converged === false ||
      Boolean(
        currentBuild?.current?.convergenceOf &&
        (currentBuild.current.status === "queued" ||
          currentBuild.current.status === "running"),
      );
    if (!unconverged || !canWrite || !main) return shared.pdf;
    return compile({ full: true });
  });
  return {
    build,
    stale,
    status,
    compiling,
    converging,
    compileError,
    compileProblems,
    compile,
    ensureConverged,
    recordEdit,
    pdf: shared.pdf,
    pdfBuildId: shared.pdfBuildId,
    pdfSaveState: shared.pdfSaveState,
  };
}
