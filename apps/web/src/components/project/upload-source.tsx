import { Button } from "@texfolia/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@texfolia/ui/components/dialog";
import { type Ref, useImperativeHandle, useRef, useState } from "react";

import { PlanLimitNotice } from "#/lib/billing/plan-limit-notice";
import type { ProjectNode } from "#/lib/projects/project.functions";
import { uploadProjectFiles } from "#/lib/projects/upload";
import { type DroppedFile, readDroppedFiles } from "#/lib/storage/browser";
import { useProjectFiles } from "#/lib/workspace/project-files-provider";

export type UploadSourceHandle = {
  open: (parentId?: string) => void;
  drop: (parentId: string, entries: Array<FileSystemEntry | File>) => void;
};

export function UploadSource({
  ref,
  nodes,
  activeId,
  onCreated,
}: {
  ref?: Ref<UploadSourceHandle>;
  nodes: ProjectNode[];
  activeId: string | undefined;
  onCreated: (node: ProjectNode, permanent: boolean) => void;
}) {
  const files = useProjectFiles();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const targetFolder = useRef<string | undefined>(undefined);
  const active = nodes.find((node) => node.id === activeId);
  const parentId =
    (active?.kind === "folder" ? active.id : active?.parentId) ??
    nodes.find((node) => node.kind === "folder" && node.parentId === null)?.id;

  async function upload(source: Promise<DroppedFile[]>) {
    const targetParentId = targetFolder.current ?? parentId;
    targetFolder.current = undefined;
    if (!targetParentId || pending) return;
    setError("");
    setPending(true);
    try {
      const dropped = await source;
      const uploaded = await uploadProjectFiles({
        files,
        nodes,
        targetParentId,
        dropped,
      });
      if (uploaded.length === 1 && uploaded[0]) onCreated(uploaded[0], true);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Upload failed. Try again when online.",
      );
    } finally {
      setPending(false);
    }
  }

  useImperativeHandle(ref, () => ({
    open: (parentId) => {
      targetFolder.current = parentId;
      input.current?.click();
    },
    drop: (parentId, entries) => {
      targetFolder.current = parentId;
      void upload(readDroppedFiles(entries));
    },
  }));

  return (
    <div className="min-w-0">
      <input
        ref={input}
        type="file"
        className="hidden"
        aria-label="Upload project source"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void upload(Promise.resolve([{ path: [file.name], file }]));
        }}
      />
      {error && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setError("");
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Upload failed</DialogTitle>
              <DialogDescription role="alert">
                <PlanLimitNotice message={error} />
              </DialogDescription>
            </DialogHeader>
            <Button variant="ghost" onClick={() => setError("")}>
              Close
            </Button>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
