import { IconDownload } from "@tabler/icons-react";
import { buildSnapshotSchema } from "@texfolia/contracts";
import { Button } from "@texfolia/ui/components/button";
import { Checkbox } from "@texfolia/ui/components/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@texfolia/ui/components/dialog";
import { type Ref, useImperativeHandle, useState } from "react";
import * as v from "valibot";

import { buildFileUrl } from "#/lib/compile/shared-pdf";
import { binaryFetchLimit, mapLimit } from "#/lib/map-limit";
import { decodeSource, type SourceFiles } from "#/lib/storage";
import { downloadFile } from "#/lib/storage/browser";
import { createZip } from "#/lib/storage/zip";
import {
  useWorkspace,
  useWorkspaceActions,
} from "#/providers/workspace-provider";

export type ProjectExportHandle = { open: () => void };

export function ProjectExport({
  ref,
  name,
  sources,
}: {
  ref?: Ref<ProjectExportHandle>;
  name: string;
  sources: () => Promise<SourceFiles>;
}) {
  const { projectId, ensureConverged } = useWorkspaceActions();
  const build = useWorkspace((state) => state.build);
  const [open, setOpen] = useState(false);
  useImperativeHandle(ref, () => ({ open: () => setOpen(true) }));
  const [includeBuild, setIncludeBuild] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function download() {
    setPending(true);
    setError("");
    try {
      const files = Object.entries(await sources()).map(([path, content]) => ({
        path,
        blob: new Blob([
          typeof content === "string" ? content : decodeSource(content.base64),
        ]),
      }));
      if (includeBuild) {
        let artifactFiles = build?.artifacts?.files ?? [];
        if (build?.artifacts?.converged === false) {
          await ensureConverged();
          const snapshotResponse = await fetch(
            `/api/compile/${encodeURIComponent(projectId)}`,
          );
          if (snapshotResponse.ok) {
            const parsed = v.safeParse(
              buildSnapshotSchema,
              await snapshotResponse.json(),
            );
            if (parsed.success)
              artifactFiles = parsed.output.artifacts?.files ?? artifactFiles;
          }
        }
        files.push(
          ...(await mapLimit(
            artifactFiles,
            binaryFetchLimit,
            async (file) => {
              const response = await fetch(buildFileUrl(projectId, file));
              if (!response.ok)
                throw new Error(
                  "Build changed during export. Try downloading again.",
                );
              return { path: `out/${file.path}`, blob: await response.blob() };
            },
          )),
        );
      }
      downloadFile(await createZip(files), `${name}.zip`);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not export project. Try again.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) setOpen(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Export project</DialogTitle>
          <DialogDescription>
            Download a ZIP of the current project sources.
          </DialogDescription>
        </DialogHeader>
        <label className="flex items-center gap-2 py-2">
          <Checkbox
            checked={includeBuild}
            disabled={pending || !build?.artifacts}
            onCheckedChange={setIncludeBuild}
          />
          Include generated out/ files
        </label>
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => void download()}
        >
          <IconDownload />
          {pending ? "Exporting…" : "Download zip"}
        </Button>
        {error && (
          <p role="alert" className="text-destructive pt-2">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
