import { useEffect, useRef, useState } from "react";

import { documentCachingStopped } from "#/lib/collaboration/cache";
import type { CollaborativeFile } from "#/lib/collaboration/file";
import { binaryFetchLimit, mapLimit } from "#/lib/map-limit";
import { projectMetadataVersion } from "#/lib/projects/metadata";
import { assertProjectSourcePaths, projectPaths } from "#/lib/projects/paths";
import {
  encodeSource,
  type SourceFiles,
  sourceHashFromKey,
} from "#/lib/storage";
import { fetchSource } from "#/lib/storage/browser";
import type { useProjectFiles } from "#/lib/workspace/project-files-provider";
import type { FileState } from "#/lib/workspace/workspace-provider";

type Saved = Awaited<ReturnType<CollaborativeFile["save"]>>;

/**
 * Saves collaborative documents to the server and snapshots sources for
 * compiles and exports.
 */
export function useSourceSave({
  projectId,
  canWrite,
  ready,
  files,
  collaboration,
  drafts,
  refreshSaved,
  refreshTitle,
}: {
  projectId: string;
  canWrite: boolean;
  ready: boolean;
  files: ReturnType<typeof useProjectFiles>;
  collaboration: {
    synchronize: () => Promise<ReadonlyMap<string, CollaborativeFile>>;
    /** Reports edits that still wait for typing to pause to the drafts. */
    flush: () => void;
  };
  drafts: Map<string, FileState>;
  /** Loads files without a live document at their saved version. */
  refreshSaved: () => Promise<void>;
  /** Updates a tab title after its saved value changes. */
  refreshTitle: (id: string) => void;
}) {
  const [sourceError, setSourceError] = useState("");
  const [saving, setSaving] = useState(false);
  const running = useRef<Promise<boolean> | null>(null);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (documentCachingStopped()) return;
      collaboration.flush();
      if (
        [...drafts.values()].some((draft) => draft.value !== draft.savedValue)
      )
        event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [drafts, collaboration]);

  /** Records a save the server acknowledged and returns the live value. */
  function recordSaved(id: string, saved: Saved, value: string) {
    if (!files.recordSourceVersion(id, saved)) return false;
    drafts.set(id, { value, savedValue: saved.value });
    refreshTitle(id);
    return true;
  }

  /**
   * A save requested during another waits for it, then saves later edits.
   * `afterSent` runs once every save is on the socket, so a message it sends
   * reaches the room after them.
   */
  async function saveSources(afterSent?: () => void): Promise<boolean> {
    if (!canWrite || !ready) return false;
    while (running.current) await running.current;
    const run = persist(afterSent);
    running.current = run;
    try {
      return await run;
    } finally {
      running.current = null;
    }
  }

  async function persist(afterSent?: () => void) {
    setSaving(true);
    setSourceError("");
    try {
      // No metadata request here: pushed events keep versions current, and the
      // room checks write access and each save's expected version itself.
      if (files.getStatus().canWrite === false)
        throw new Error("Viewers cannot save project files");
      // Files without a live document have no edits here, and the room saves
      // collaborators' edits by itself.
      const live = await collaboration.synchronize();
      const saves = [...live].flatMap(([id, file]) => {
        // Skip files the server has already persisted at the known version.
        if (
          file.isSaved(files.sourceVersions[id]?.objectKey) &&
          file.text.toString() === drafts.get(id)?.savedValue
        )
          return [];
        // Sends the file's edits and the save now; the answer comes later.
        const saving = file.save();
        return [
          saving.then((saved) => recordSaved(id, saved, file.text.toString())),
        ];
      });
      afterSent?.();
      await Promise.all(saves);
      return true;
    } catch (error) {
      setSourceError(
        error instanceof Error
          ? error.message
          : "Sources could not be saved. Your local edits are still cached.",
      );
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function sourceFiles(): Promise<SourceFiles>;
  async function sourceFiles(mode: "compile"): Promise<{ structure: string }>;
  async function sourceFiles(
    mode?: "compile",
  ): Promise<SourceFiles | { structure: string }> {
    const saved = mode === "compile";
    // Pushed events keep the tree current for a compile, which the room saves.
    if (!saved) await files.refresh();
    const nodes = files.nodes.toArray;
    if (saved) assertProjectSourcePaths(nodes);
    const paths = projectPaths(nodes);
    const versions = files.snapshotSourceVersions();
    // With live text, so a compile's matches the tree before its saves.
    const metadataVersion = await projectMetadataVersion({
      nodes,
      sourceVersions: versions,
      textSource: "live",
    });
    if (saved) {
      // The compiler reads the saved project, so every upload must be in.
      for (const node of nodes) {
        const path = paths.get(node.id);
        const objectKey = versions[node.id]?.objectKey ?? null;
        if (node.kind === "binary" && path && !sourceHashFromKey(objectKey))
          throw new Error(`Save ${path} before compiling`);
      }
      return { structure: metadataVersion };
    }
    const live = await collaboration.synchronize();
    await refreshSaved();
    const sources: Record<string, string | { base64: string }> = {};
    for (const node of nodes) {
      const path = paths.get(node.id);
      if (node.kind !== "text" || !path) continue;
      sources[path] =
        live.get(node.id)?.text.toString() ?? drafts.get(node.id)?.value ?? "";
    }
    const binaries = nodes.flatMap((node) => {
      const path = paths.get(node.id);
      return node.kind === "binary" && path ? [{ id: node.id, path }] : [];
    });
    await mapLimit(binaries, binaryFetchLimit, async ({ id, path }) => {
      const response = await fetchSource(
        projectId,
        id,
        path,
        files.sourceVersions[id]?.objectKey,
      );
      sources[path] = {
        base64: encodeSource(new Uint8Array(await response.arrayBuffer())),
      };
    });
    const current = await files.refresh();
    if (
      (await projectMetadataVersion({ ...current, textSource: "live" })) !==
      metadataVersion
    )
      throw new Error(
        "Project files changed during export. Try downloading again.",
      );
    // Export uses live collaborative text; compiled sources use saved hashes.
    const exported: SourceFiles = {};
    for (const [path, source] of Object.entries(sources)) {
      if (typeof source === "string" || "base64" in source)
        exported[path] = source;
    }
    return exported;
  }

  return {
    saving,
    sourceError,
    saveInProgress: () => running.current !== null,
    saveSources,
    sourceFiles,
    recordSaved,
  };
}
