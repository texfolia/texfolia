import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Check, ChevronsUpDown, Download, FolderKanban } from "lucide-react";
import { useState } from "react";

import { Button } from "#lib/components/ui/button.tsx";
import * as Command from "#lib/components/ui/command.tsx";
import * as Popover from "#lib/components/ui/popover.tsx";
import {
  navigationQuery,
  projectsQuery,
} from "#lib/projects/projects.functions.ts";
import { useProject, useWorkspace } from "#lib/projects/workspace-context.ts";

import styles from "./project-panels.module.css";

/** Names the open project, and opens another. */
export function ProjectSwitcher() {
  const projectName = useProject((project) => project.projectName);
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label={`Switch project, ${projectName}`}
        title={projectName}
        className={styles.projectNameBtn}
      >
        <span className={styles.truncate}>{projectName}</span>
        <ChevronsUpDown size={12} aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Content
        aria-label="Switch project"
        align="start"
        sideOffset={4}
        className="z-60 w-72 gap-0 overflow-hidden p-0 shadow-lg"
      >
        <Projects onClose={() => setOpen(false)} />
      </Popover.Content>
    </Popover.Root>
  );
}

function Projects({ onClose }: { onClose: () => void }) {
  const { projectId } = useWorkspace();
  const projectName = useProject((project) => project.projectName);
  const navigate = useNavigate();
  // The recent ones are here already, and are the first of all.
  const { recentProjects } = useSuspenseQuery(navigationQuery).data;
  const { data: projects = recentProjects } = useQuery(projectsQuery("all"));
  const others = projects.filter(({ id }) => id !== projectId);

  return (
    <>
      <Command.Root>
        <Command.Input
          aria-label="Find a project"
          placeholder="Find a project…"
        />
        <Command.Empty>No matching projects.</Command.Empty>
        <Command.List aria-label="Projects">
          {[{ id: projectId, name: projectName }, ...others].map(
            ({ id, name }) => (
              <Command.Item
                key={id}
                value={id}
                label={name}
                onSelect={() => {
                  onClose();
                  if (id !== projectId)
                    void navigate({
                      to: "/project/$projectId",
                      params: { projectId: id },
                    });
                }}
              >
                <span className={styles.truncate}>{name}</span>
                {id === projectId && (
                  <>
                    <span className="sr-only">(open)</span>
                    <Check aria-hidden="true" />
                  </>
                )}
              </Command.Item>
            ),
          )}
        </Command.List>
      </Command.Root>
      <div className="flex justify-between border-t p-1">
        <Button variant="ghost" size="xs" render={<Link to="/projects" />}>
          <FolderKanban aria-hidden="true" />
          <span>All projects</span>
        </Button>
        <Button
          variant="ghost"
          size="xs"
          render={<a href={`/api/export/${projectId}`} download />}
          onClick={onClose}
        >
          <Download aria-hidden="true" />
          <span>Download ZIP</span>
        </Button>
      </div>
    </>
  );
}
