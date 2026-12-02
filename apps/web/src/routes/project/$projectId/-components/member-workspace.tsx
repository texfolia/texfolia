import { useMemo } from "react";
import * as v from "valibot";

import {
  defaultSpellingLanguage,
  spellingLanguageSchema,
} from "#/lib/editor/spelling/languages";
import type { ProjectDetails } from "#/lib/projects/project.functions";
import {
  type createProjectFilesStore,
  ProjectFilesProvider,
} from "#/providers/project-files-provider";
import { SettingsProvider } from "#/providers/settings-provider";
import { ThemeProvider } from "#/providers/theme-provider";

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
    () => ({
      id: project.id,
      canWrite: project.canWrite,
      formatting: {
        indent: project.formatIndent,
        wrap: project.formatWrap,
        width: project.formatWidth,
      },
      spelling: v.parse(
        v.fallback(spellingLanguageSchema, defaultSpellingLanguage),
        project.spellcheckLanguage,
      ),
      engine: project.engine,
      setMainFile: files.setMainFile,
    }),
    [project, files],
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
