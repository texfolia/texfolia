import { type ReactNode, Suspense, useState } from "react";

import { lazyPart, type LoadFailedProps } from "#components/lazy-part.tsx";
import { Button } from "#components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "#components/ui/dialog.tsx";
import {
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

export const ShareDialog = lazyPart(
  () => import("./share-dialog.tsx").then((dialog) => dialog.ShareDialog),
  DialogFailed,
);
export const ProjectSettingsDialog = lazyPart(
  () =>
    import("./settings-dialog.tsx").then(
      (dialog) => dialog.ProjectSettingsDialog,
    ),
  DialogFailed,
);

export function ProjectDialogs() {
  const share = useWorkspaceState((state) => state.shareDialogOpen);
  const settings = useWorkspaceState((state) => state.settingsDialogOpen);
  return (
    <>
      <OnceOpened open={share}>
        <ShareDialog />
      </OnceOpened>
      <OnceOpened open={settings}>
        <ProjectSettingsDialog />
      </OnceOpened>
    </>
  );
}

/** Stays after it closes, for its closing animation. */
function OnceOpened({
  open,
  children,
}: {
  open: boolean;
  children: ReactNode;
}) {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return opened && <Suspense>{children}</Suspense>;
}

function DialogFailed({ retry }: LoadFailedProps) {
  const workspace = useWorkspace();
  const open = useWorkspaceState(
    (state) => state.shareDialogOpen || state.settingsDialogOpen,
  );
  return (
    <Dialog
      open={open}
      onOpenChange={() =>
        workspace.update({ shareDialogOpen: false, settingsDialogOpen: false })
      }
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>This did not load</DialogTitle>
          <DialogDescription>
            Check your connection, then try again.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={retry}>Try again</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
