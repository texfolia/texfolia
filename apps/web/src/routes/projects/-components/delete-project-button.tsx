import { toast } from "@texfolia/ui/components/toast";
import { useState } from "react";

import { ConfirmAlert } from "#/components/confirm-dialog";
import { type Project, restoreProject } from "#/lib/projects/project.functions";
import { trashRetentionDays } from "#/lib/projects/project.schema";
import { useProjects } from "#/routes/projects/-components/projects-provider";

export function DeleteProjectButton({
  project,
  open,
  onOpenChange,
}: {
  project: Pick<Project, "id" | "name">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const projects = useProjects();
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    setIsDeleting(true);
    setError(null);

    try {
      await projects.remove(project.id);
    } catch {
      toast.add({
        title: "Project was not moved to the trash",
        description: "Please try again.",
        type: "error",
      });
      setError("Unable to move your project to the trash. Please try again.");
      setIsDeleting(false);
      return;
    }

    onOpenChange(false);
    setIsDeleting(false);
    const id = toast.add({
      title: `“${project.name}” moved to the trash`,
      type: "success",
      actionProps: {
        children: "Undo",
        onClick: () => {
          toast.close(id);
          void undo();
        },
      },
    });
  }

  async function undo() {
    try {
      await restoreProject({ data: { projectId: project.id } });
      await projects.refresh();
    } catch {
      toast.add({
        title: "Could not restore project",
        description: "Restore it from the trash.",
        type: "error",
      });
    }
  }

  return (
    <ConfirmAlert
      open={open}
      onOpenChange={(nextOpen) => {
        setError(null);
        onOpenChange(nextOpen);
      }}
      title="Move project to trash?"
      description={`“${project.name}” will be closed for everyone, and its share links will stop working. You can restore it from the trash for ${trashRetentionDays} days. After that it is permanently deleted.`}
      error={error}
      pending={isDeleting}
      action="Move to trash"
      pendingAction="Moving…"
      onConfirm={() => void handleDelete()}
    />
  );
}
