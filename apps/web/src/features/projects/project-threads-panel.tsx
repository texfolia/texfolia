import { SquarePen, X } from "@lucide/solid";
import {
  createVirtualizer,
  type VirtualItem,
  type Virtualizer,
} from "@ui-sdk/core";
import { Toolbar, ToolbarButton } from "@ui-sdk/solid/toolbar";
import {
  Tooltip,
  TooltipContent,
  TooltipShortcut,
  TooltipTrigger,
} from "@ui-sdk/solid/tooltip";
import {
  createEffect,
  createSignal,
  For,
  onSettled,
  Show,
  type ParentProps,
} from "solid-js";

import { useAgentThreads } from "#/features/ai/agent-threads";
import type { AssistantThread } from "#/features/ai/threads";
import { useProject } from "#/features/projects/project-provider";

// A row's height before it's measured: a title line and a detail line.
const rowEstimate = 48;

const dateFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});
const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});

function updatedLabel(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toDateString() === new Date().toDateString()
    ? timeFormat.format(date)
    : dateFormat.format(date);
}

function ThreadRow(props: {
  thread: AssistantThread;
  active: boolean;
  disabled: boolean;
  onOpen: () => void;
}) {
  const detail = () =>
    [
      props.thread.mode === "edit" ? "" : props.thread.mode,
      props.thread.visibility === "shared" ? "shared" : "",
      props.thread.activeRun ? "running" : "",
      updatedLabel(props.thread.updatedAt),
    ]
      .filter(Boolean)
      .join(" · ");

  return (
    <button
      type="button"
      class="hover:bg-muted aria-current:bg-accent flex w-full min-w-0 flex-col items-start gap-0.5 px-3 py-1.5 text-start text-sm disabled:opacity-50"
      aria-current={props.active ? "true" : undefined}
      disabled={props.disabled}
      onClick={() => props.onOpen()}
    >
      <span class="w-full truncate">{props.thread.title}</span>
      <span class="text-muted-foreground w-full truncate text-xs">
        {detail()}
      </span>
    </button>
  );
}

/** A rendered row, placed where the virtualizer says and measured while it shows. */
function MeasuredRow(
  props: ParentProps<{
    rows: Virtualizer;
    index: number;
    start: number;
    setSize: number;
  }>,
) {
  let el: HTMLDivElement | undefined;
  // Keyed rows keep their element while their index shifts.
  createEffect(
    () => props.index,
    (index) => (el ? props.rows.measure(index, el) : undefined),
  );
  return (
    <div
      ref={(node) => {
        el = node;
      }}
      role="listitem"
      aria-setsize={props.setSize}
      aria-posinset={props.index + 1}
      class="absolute inset-x-0 top-0"
      style={{ transform: `translateY(${props.start}px)` }}
    >
      {props.children}
    </div>
  );
}

/** The project's agent chats, rendering only the rows in view. */
function ThreadList() {
  const project = useProject();
  const agent = useAgentThreads();
  let scroller: HTMLDivElement | undefined;

  const rows = createVirtualizer({
    count: () => agent.threads().length,
    estimate: () => rowEstimate,
    key: (index) => agent.threads()[index]?.id ?? String(index),
    onEnd: () => void agent.loadMore(),
  });
  const [items, setItems] = createSignal<VirtualItem[]>(rows.items());
  const [size, setSize] = createSignal(rows.size());

  onSettled(() => {
    if (!scroller) return;
    const disconnect = rows.connect(scroller);
    const unsubscribe = rows.subscribe(() => {
      setItems(rows.items());
      setSize(rows.size());
    });
    setItems(rows.items());
    setSize(rows.size());
    return () => {
      unsubscribe();
      disconnect();
    };
  });

  // The list changes without a scroll when chats load, open or get renamed.
  createEffect(agent.threads, () => {
    rows.refresh();
    setItems(rows.items());
    setSize(rows.size());
  });

  return (
    <div
      ref={(el) => {
        scroller = el;
      }}
      class="relative min-h-0 flex-1 overflow-y-auto"
    >
      <div
        role="list"
        aria-label="Chats"
        class="relative w-full"
        style={{ height: `${size()}px` }}
      >
        <For each={items()} keyed={(item) => item.key}>
          {(item) => (
            <Show when={agent.threads()[item().index]}>
              {(thread) => (
                <MeasuredRow
                  rows={rows}
                  index={item().index}
                  start={item().start}
                  setSize={agent.more() ? -1 : agent.threads().length}
                >
                  <ThreadRow
                    thread={thread()}
                    active={thread().id === agent.activeId()}
                    disabled={agent.pending()}
                    onOpen={() => {
                      project.setLeftOpen(true);
                      void agent.open(thread().id);
                    }}
                  />
                </MeasuredRow>
              )}
            </Show>
          )}
        </For>
      </div>
      <Show when={agent.loadingMore()}>
        <p class="text-muted-foreground px-3 py-2 text-xs">Loading chats…</p>
      </Show>
    </div>
  );
}

/** A toggleable list of the agent's chats, left of the agent sidebar. */
export function ProjectThreadsPanel() {
  const project = useProject();
  const agent = useAgentThreads();
  onSettled(() => agent.start());
  const canCreate = () => !agent.pending() && Boolean(agent.config()?.enabled);

  return (
    <aside
      id="sidebar-threads"
      aria-label="Chats"
      class="flex h-full min-h-0 flex-col overflow-hidden"
    >
      <div class="border-border flex shrink-0 items-center justify-between gap-2 border-b py-1 ps-3 pe-1">
        <h2 class="text-sm font-medium">Chats</h2>
        <Toolbar aria-label="Chat actions">
          <Tooltip>
              <TooltipTrigger
                render={(triggerProps) => (
                  <ToolbarButton
                    {...triggerProps}
                    aria-label="New chat"
                    disabled={!canCreate()}
                    onClick={() => {
                      project.setLeftOpen(true);
                      void agent.manage({
                        kind: "create",
                        mode: project.state.canWrite ? "edit" : "research",
                      });
                    }}
                  >
                    <SquarePen aria-hidden="true" />
                  </ToolbarButton>
                )}
              />
              <TooltipContent side="bottom">New chat</TooltipContent>
            </Tooltip>
          <Tooltip shortcut="mod+shift+h">
            <TooltipTrigger
              render={(triggerProps) => (
                <ToolbarButton
                  {...triggerProps}
                  aria-label="Close chats"
                  onClick={() => project.setThreadsOpen(false)}
                >
                  <X aria-hidden="true" />
                </ToolbarButton>
              )}
            />
            <TooltipContent side="bottom">
              Close chats
              <TooltipShortcut />
            </TooltipContent>
          </Tooltip>
        </Toolbar>
      </div>
      <Show when={agent.error()}>
          <p role="alert" class="text-destructive px-3 py-2 text-sm">
            {agent.error()}
          </p>
        </Show>
        <Show
          when={agent.threads().length > 0}
          fallback={
            <p class="text-muted-foreground p-3 text-sm">
              {agent.pending() ? "Loading chats…" : "No chats yet."}
            </p>
          }
        >
          <ThreadList />
        </Show>
    </aside>
  );
}
