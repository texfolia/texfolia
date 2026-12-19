import {
  ArrowUpRight,
  Copy,
  Ellipsis,
  PencilLine,
  RotateCcw,
  Tags,
  Trash2,
} from "@lucide/solid";
import { createContext, For, Show, useContext } from "solid-js";

import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/dropdown-menu";
import { PersonAvatar } from "~/components/ui/person-avatar";
import { Skeleton } from "~/components/ui/skeleton";
import type {
  ProjectAction,
  ProjectPerson,
  ProjectRow,
} from "~/data/load-project";
import { tagChipStyle } from "~/lib/projects/tag-colors";

import styles from "./projects-table.module.css";
import buttonStyles from "~/components/ui/button.module.css";

const shownPeople = 4;

export function People(props: { people: ProjectPerson[] }) {
  const env = useEnv();
  const others = () =>
    props.people.filter((person) => person.id !== env.userId());
  const extra = () => others().length - shownPeople;
  return (
    <div
      class={styles.people}
      role="img"
      aria-label={others()
        .map((person) => person.name)
        .join(", ")}
      hidden={!others().length}
    >
      <For each={others().slice(0, shownPeople)} keyed={(person) => person.id}>
        {(person) => (
          <PersonAvatar
            id={person().id}
            name={person().name}
            image={person().image}
            class="size-6 text-[10px]"
          />
        )}
      </For>
      <Show when={extra() > 0}>
        <span class="text-muted-foreground grid size-6 place-items-center rounded-full bg-(--pressed) text-[10px] font-medium">
          +{extra()}
        </span>
      </Show>
    </div>
  );
}

const dayMs = 24 * 60 * 60 * 1000;

/** "Just now", "3 hours ago", "Yesterday", then a date. */
function formatChanged(date: Date, now: number) {
  const elapsed = now - date.getTime();
  const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  if (elapsed < 60_000) return "Just now";
  if (elapsed < 60 * 60_000)
    return relative.format(-Math.floor(elapsed / 60_000), "minute");
  if (elapsed < dayMs)
    return relative.format(-Math.floor(elapsed / (60 * 60_000)), "hour");
  if (elapsed < 7 * dayMs)
    return relative.format(-Math.floor(elapsed / dayMs), "day");
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
  }).format(date);
}

type ProjectsTableEnv = {
  trashed: () => boolean;
  busy: () => boolean;
  now: () => number | undefined;
  userId: () => string | null;
  menuAction: (value: string, project: ProjectRow) => void;
  onAction: (action: ProjectAction) => Promise<boolean>;
};

export const ProjectsTableContext = createContext<ProjectsTableEnv>();

function useEnv() {
  const env = useContext(ProjectsTableContext);
  if (!env) throw new Error("Project cells must render inside ProjectsTable.");
  return env;
}

export function NameCell(props: { project: ProjectRow }) {
  const env = useEnv();
  return (
    <div class="flex min-w-0 flex-col gap-1.5">
      <Show
        when={!env.trashed()}
        fallback={<span class={styles.nameText}>{props.project.name}</span>}
      >
        <a href={`/project/${props.project.id}`} class={styles.nameLink}>
          {props.project.name}
        </a>
      </Show>
      <Show when={props.project.tags.length}>
        <ul class="m-0 flex list-none flex-wrap gap-1 p-0" aria-label="Tags">
          <For each={props.project.tags} keyed={(tag) => tag.name}>
            {(tag) => (
              <li
                class="rounded px-1.5 py-px text-[11px] leading-4 font-medium"
                style={tagChipStyle(tag().color)}
              >
                {tag().name}
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
}

export function ChangedCell(props: { date: Date }) {
  const env = useEnv();
  return (
    <time
      class="text-muted-foreground inline-flex min-w-20 items-center text-xs whitespace-nowrap"
      datetime={props.date.toISOString()}
    >
      {env.now() === undefined ? (
        <Skeleton class="h-4 w-20" />
      ) : (
        formatChanged(props.date, env.now()!)
      )}
    </time>
  );
}

export function ActionsCell(props: { project: ProjectRow }) {
  const env = useEnv();
  return (
    <div class="relative z-10 flex justify-end">
      <Show
        when={!env.trashed()}
        fallback={
          <Button
            variant="outline"
            size="sm"
            disabled={env.busy()}
            onClick={() =>
              env.onAction({ type: "restore", projectId: props.project.id })
            }
          >
            <RotateCcw aria-hidden="true" />
            Restore
          </Button>
        }
      >
        <Menu
          onAction={(value) => env.menuAction(String(value), props.project)}
        >
          <MenuTrigger
            aria-label={`Actions for ${props.project.name}`}
            disabled={env.busy()}
            data-variant="ghost"
            data-size="icon-sm"
            class={[buttonStyles.button, styles.actions]}
          >
            <Ellipsis aria-hidden="true" />
          </MenuTrigger>
          <MenuContent align="end" class="min-w-48">
            <MenuItem value="open">
              <MenuItemIcon>
                <ArrowUpRight aria-hidden="true" />
              </MenuItemIcon>
              Open
            </MenuItem>
            <Show when={props.project.canManage}>
              <MenuItem value="rename">
                <MenuItemIcon>
                  <PencilLine aria-hidden="true" />
                </MenuItemIcon>
                Rename…
              </MenuItem>
            </Show>
            <MenuItem value="tags">
              <MenuItemIcon>
                <Tags aria-hidden="true" />
              </MenuItemIcon>
              Edit tags…
            </MenuItem>
            <MenuItem value="duplicate">
              <MenuItemIcon>
                <Copy aria-hidden="true" />
              </MenuItemIcon>
              Duplicate
            </MenuItem>
            <Show when={props.project.canManage}>
              <MenuSeparator />
              <MenuItem
                value="trash"
                class="text-destructive"
                data-agent-confirm={`Moves ${props.project.name} to the trash`}
              >
                <MenuItemIcon>
                  <Trash2 aria-hidden="true" />
                </MenuItemIcon>
                Move to trash
              </MenuItem>
            </Show>
          </MenuContent>
        </Menu>
      </Show>
    </div>
  );
}
