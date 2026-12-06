import { IconChevronDown } from "@tabler/icons-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@texfolia/ui/components/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@texfolia/ui/components/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@texfolia/ui/components/popover";
import { Spinner } from "@texfolia/ui/components/spinner";
import { useMemo, useRef, useState } from "react";

import { getProjects } from "#/lib/projects/project.functions";
import {
  orderProjects,
  type ProjectSummary,
  readRecentProjects,
} from "#/lib/workspace/recent-projects";

async function fetchAllProjects(): Promise<ProjectSummary[]> {
  const rows: ProjectSummary[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await getProjects({
      data: cursor ? { cursor, limit: 200 } : { limit: 200 },
    });
    for (const { id, name, updatedAt } of page.projects)
      rows.push({ id, name, updatedAt });
    if (!page.nextCursor) return rows;
    cursor = page.nextCursor;
  }
}

export function ProjectSwitcher({
  projectId,
  name,
  userId,
  switching,
  onSelectProject,
}: {
  projectId: string;
  name: string;
  userId: string;
  switching: boolean;
  onSelectProject: (projectId: string) => void;
}) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState("");
  const [recentIds, setRecentIds] = useState(() => readRecentProjects(userId));

  const queryKey = ["projects-switcher", userId] as const;
  const prefetch = () =>
    void queryClient.prefetchQuery({
      queryKey,
      staleTime: 30_000,
      queryFn: fetchAllProjects,
    });
  const {
    data: projects = [],
    isPending,
    isError,
    refetch,
  } = useQuery({
    queryKey,
    enabled: open,
    staleTime: 30_000,
    queryFn: fetchAllProjects,
  });

  const list = useMemo(
    () =>
      orderProjects({
        projects,
        currentId: projectId,
        currentName: name,
        recentIds,
        query,
      }),
    [projects, projectId, name, recentIds, query],
  );
  const visible = list.searching
    ? list.matches
    : [...list.recent, ...list.others];
  const selected = visible.some((item) => item.id === active)
    ? active
    : (visible[0]?.id ?? "");

  function handleOpenChange(next: boolean) {
    if (next) {
      setQuery("");
      setActive("");
      setRecentIds(readRecentProjects(userId));
    }
    setOpen(next);
  }

  function pick(id: string) {
    setOpen(false);
    if (id !== projectId) onSelectProject(id);
  }

  const renderItem = (item: ProjectSummary) => {
    const isCurrent = item.id === projectId;
    return (
      <CommandItem
        key={item.id}
        value={item.id}
        data-checked={isCurrent || undefined}
        aria-current={isCurrent ? "page" : undefined}
        onSelect={() => pick(item.id)}
      >
        <span className="min-w-0 flex-1 truncate" title={item.name}>
          {item.name}
        </span>
        {isCurrent && (
          <span className="text-muted-foreground shrink-0 text-xs">
            Current
          </span>
        )}
      </CommandItem>
    );
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <h1 className="flex max-w-44 min-w-0 shrink items-center sm:max-w-64">
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              size="xs"
              disabled={switching}
              aria-label={`Switch project: ${name}`}
              title={name}
              className="max-w-full min-w-0"
              onPointerEnter={prefetch}
              onFocus={prefetch}
            />
          }
        >
          <span className="truncate">{name}</span>
          {switching ? (
            <Spinner data-icon="inline-end" aria-hidden="true" />
          ) : (
            <IconChevronDown data-icon="inline-end" aria-hidden="true" />
          )}
        </PopoverTrigger>
      </h1>
      <PopoverContent
        align="start"
        sideOffset={6}
        initialFocus={inputRef}
        aria-label="Switch project"
        className="w-72 max-w-[calc(100vw-1rem)] gap-0 overflow-hidden p-0"
      >
        <Command
          shouldFilter={false}
          loop
          value={selected}
          onValueChange={setActive}
        >
          <CommandInput
            ref={inputRef}
            autoFocus
            aria-label="Search projects"
            placeholder="Search projects…"
            spellCheck={false}
            value={query}
            onValueChange={(next) => {
              setQuery(next);
              setActive("");
            }}
          />
          <CommandList aria-label="Projects" className="max-h-72">
            {list.searching ? (
              <>
                <CommandEmpty>No matching projects.</CommandEmpty>
                {list.matches.length > 0 && (
                  <CommandGroup heading="Projects">
                    {list.matches.map(renderItem)}
                  </CommandGroup>
                )}
              </>
            ) : (
              <>
                {list.recent.length > 0 && (
                  <CommandGroup heading="Recent">
                    {list.recent.map(renderItem)}
                  </CommandGroup>
                )}
                {list.others.length > 0 && (
                  <>
                    <CommandSeparator />
                    <CommandGroup heading="All projects">
                      {list.others.map(renderItem)}
                    </CommandGroup>
                  </>
                )}
              </>
            )}
            {isPending && (
              <div
                role="status"
                className="text-muted-foreground flex items-center gap-2 px-3 py-2 text-xs"
              >
                <Spinner aria-hidden="true" />
                Loading projects…
              </div>
            )}
            {isError && (
              <div
                role="alert"
                className="text-muted-foreground flex items-center justify-between gap-2 px-3 py-2 text-xs"
              >
                <span>Couldn’t load projects.</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => void refetch()}
                >
                  Retry
                </Button>
              </div>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
