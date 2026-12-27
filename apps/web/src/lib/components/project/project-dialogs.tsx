import { type ReactNode, Suspense, useState } from "react";

import { lazyPart, type LoadFailedProps } from "#lib/components/lazy-part.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import * as Dialog from "#lib/components/ui/dialog.tsx";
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
    import("./project-settings-dialog.tsx").then(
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
    <Dialog.Root
      open={open}
      onOpenChange={() =>
        workspace.update({ shareDialogOpen: false, settingsDialogOpen: false })
      }
    >
      <Dialog.Backdrop />
      <Dialog.Content width="24rem">
        <Dialog.Header>
          <Dialog.Title>This did not load</Dialog.Title>
          <Dialog.Description>
            Check your connection, then try again.
          </Dialog.Description>
        </Dialog.Header>
        <Dialog.Footer>
          <Button size="sm" onClick={retry}>
            Try again
          </Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  );
}
