import { Link, useNavigate } from "@tanstack/react-router";
import { sourcePathSchema } from "@texfolia/contracts";
import { mebibyte } from "@texfolia/contracts/plans";
import { useId, useRef, useState } from "react";
import * as v from "valibot";

import { PlanLimitNotice } from "#/components/plan-limit-notice";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { importProjectFiles } from "#/lib/projects/project.functions";
import {
  encodeSource,
  maxSourceFileBytes,
  maxSourceProjectBytes,
  sourceFileKind,
} from "#/lib/storage";

export function FilesProjectForm({
  onPendingChange,
}: {
  onPendingChange: (pending: boolean) => void;
}) {
  const navigate = useNavigate();
  const id = useId();
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  function choose(selected: FileList | null) {
    if (!selected?.length) return;
    setError("");
    const next = Array.from(selected);
    if (next.length > 400) {
      setError("Choose at most 400 files.");
      return;
    }
    if (next.some((file) => file.size > maxSourceFileBytes)) {
      setError(
        "Each file must be " +
          maxSourceFileBytes / mebibyte +
          " MiB or smaller.",
      );
      return;
    }
    if (
      next.reduce((total, file) => total + file.size, 0) > maxSourceProjectBytes
    ) {
      setError(
        "Project files must total " +
          maxSourceProjectBytes / mebibyte +
          " MiB or less.",
      );
      return;
    }
    setFiles(next);
    if (!name)
      setName(
        next[0]?.webkitRelativePath.split("/")[0] ||
          next[0]?.name.replace(/\.[^.]+$/, "") ||
          "",
      );
  }
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        if (pending) return;
        setPending(true);
        onPendingChange(true);
        setError("");
        try {
          const sources: {
            path: string;
            kind: ReturnType<typeof sourceFileKind>;
            content: string;
          }[] = [];
          for (const file of files) {
            const path = file.webkitRelativePath
              ? file.webkitRelativePath.split("/").slice(1).join("/")
              : file.name;
            const parsed = v.safeParse(sourcePathSchema, path);
            if (!parsed.success)
              throw new Error(`${path}: ${parsed.issues[0]?.message}`);
            const kind = sourceFileKind(file);
            sources.push({
              path: parsed.output,
              kind,
              content: encodeSource(new Uint8Array(await file.arrayBuffer())),
            });
          }
          const created = await importProjectFiles({
            data: { name, files: sources },
          });
          await navigate({
            to: "/project/$projectId",
            params: { projectId: created.id },
          });
        } catch (failure) {
          setError(
            failure instanceof Error
              ? failure.message
              : "Upload failed. Please try again.",
          );
        } finally {
          setPending(false);
          onPendingChange(false);
        }
      }}
    >
      <p className="text-muted-foreground text-sm">
        Bring up to 400 LaTeX source files, images, and bibliographies.{" "}
        <Link to="/pricing" className="underline">
          Storage limits depend on your plan.
        </Link>
      </p>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => filesInput.current?.click()}
        >
          Choose files
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => folderInput.current?.click()}
        >
          Choose folder
        </Button>
      </div>
      <input
        ref={filesInput}
        type="file"
        multiple
        className="hidden"
        aria-label="Project files"
        disabled={pending}
        onChange={(event) => {
          choose(event.target.files);
          event.target.value = "";
        }}
      />
      <input
        ref={(node) => {
          folderInput.current = node;
          node?.setAttribute("webkitdirectory", "");
        }}
        type="file"
        multiple
        className="hidden"
        aria-label="Project folder"
        disabled={pending}
        onChange={(event) => {
          choose(event.target.files);
          event.target.value = "";
        }}
      />
      {files.length > 0 && (
        <div className="rounded-lg border p-3">
          <p className="mb-2 text-sm font-medium">
            {files.length} file{files.length === 1 ? "" : "s"} selected
          </p>
          <ul className="text-muted-foreground max-h-32 overflow-auto text-xs">
            {files.map((file) => (
              <li
                key={file.webkitRelativePath || file.name}
                className="truncate py-0.5"
              >
                {file.webkitRelativePath || file.name}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor={id}>Project name</Label>
        <Input
          id={id}
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          disabled={pending}
          placeholder="My project"
        />
      </div>
      {error && (
        <p role="alert" className="text-destructive text-sm">
          <PlanLimitNotice message={error} />
        </p>
      )}
      <Button
        className="self-start"
        type="submit"
        disabled={pending || !files.length}
      >
        {pending ? "Uploading…" : "Create project"}
      </Button>
    </form>
  );
}
