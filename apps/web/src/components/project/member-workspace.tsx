import { useMemo } from "react";

import type { ProjectDetails } from "#/lib/projects/project.functions";
import { SettingsProvider } from "#/lib/settings/settings-provider";
import { ThemeProvider } from "#/lib/theme/theme-provider";
import {
  type createProjectFilesStore,
  ProjectFilesProvider,
} from "#/lib/workspace/project-files-provider";

import { ProjectWorkspace } from "./project-workspace";
import { WorkspaceQueries } from "./workspace-queries";

// The full editor, for signed-in people with access. Anonymous guests get
// `GuestWorkspace` instead and never download this module.
export function MemberWorkspace({
  project,
  files,
  userId,
  initialThread,
  initialView,
}: {
  project: ProjectDetails;
  files: ReturnType<typeof createProjectFilesStore>;
  userId: string;
  initialThread?: string;
  initialView?: "scratchpad";
}) {
  const settings = useMemo(
    () => ({ id: project.id, canWrite: project.canWrite }),
    [project.id, project.canWrite],
  );
  return (
    <WorkspaceQueries>
      <ThemeProvider userId={userId}>
        <SettingsProvider key={project.id} userId={userId} project={settings}>
          <ProjectFilesProvider store={files}>
            <ProjectWorkspace
              project={project}
              userId={userId}
              initialThread={initialThread}
              initialView={initialView}
            />
          </ProjectFilesProvider>
        </SettingsProvider>
      </ThemeProvider>
    </WorkspaceQueries>
  );
}
