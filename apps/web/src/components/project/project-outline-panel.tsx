import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import { Item, ItemContent } from "~/components/ui/item";
import { SkeletonRows } from "~/components/ui/skeleton";
import {
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemIndicator,
  TreeItemLabel,
} from "~/components/ui/tree";
import {
  type OutlineEntry,
  projectOutline,
} from "~/lib/editor/latex/analysis/outline";
import { useProject } from "~/providers/project-provider";

function entryKey(entry: OutlineEntry, index: number) {
  return `${entry.path}:${entry.line}:${index}`;
}

function OutlineItems(props: {
  entries: OutlineEntry[];
  onReveal: (path: string, line: number) => void;
}) {
  return (
    <For each={props.entries}>
      {(entry, index) => (
        <TreeItem
          value={entryKey(entry, index())}
          branch={entry.children.length > 0}
        >
          <TreeItemLabel onClick={() => props.onReveal(entry.path, entry.line)}>
            <Show when={entry.children.length > 0}>
              <TreeItemIndicator />
            </Show>
            <span>{entry.title}</span>
          </TreeItemLabel>
          <Show when={entry.children.length > 0}>
            <TreeGroup>
              <OutlineItems
                entries={entry.children}
                onReveal={props.onReveal}
              />
            </TreeGroup>
          </Show>
        </TreeItem>
      )}
    </For>
  );
}

export function ProjectOutlinePanel() {
  const project = useProject();
  const [entries, setEntries] = createSignal<OutlineEntry[]>([]);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal("");
  let activeRequest: AbortController | undefined;

  async function refresh() {
    activeRequest?.abort();
    const controller = new AbortController();
    activeRequest = controller;
    setLoading(true);
    setError("");
    try {
      const sources = await project.searchSources(controller.signal);
      if (controller.signal.aborted) return;
      const map = new Map(sources.map((item) => [item.path, item.text]));
      const root =
        project.mainFile()?.path ??
        project.paths().get(project.activePanelId() ?? "") ??
        sources[0]?.path;
      setEntries(projectOutline(map, root));
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(
          cause instanceof Error ? cause.message : "Could not load outline.",
        );
      }
    } finally {
      if (activeRequest === controller) setLoading(false);
    }
  }

  onCleanup(() => activeRequest?.abort());

  createEffect(
    () => ({ main: project.mainFile()?.path, count: project.files().length }),
    () => {
      void refresh();
    },
  );

  return (
    <section aria-label="Document outline" class="grid gap-2">
      <Item>
        <ItemContent>Outline</ItemContent>
        <Button
          variant="outline"
          disabled={loading()}
          onClick={() => void refresh()}
        >
          Refresh
        </Button>
      </Item>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
      <Show
        when={entries().length > 0}
        fallback={
          <p>
            {loading() ? <SkeletonRows icon outline /> : "No headings found."}
          </p>
        }
      >
        <Tree aria-label="Outline">
          <OutlineItems
            entries={entries()}
            onReveal={(path, line) => project.revealSource(path, line)}
          />
        </Tree>
      </Show>
    </section>
  );
}
