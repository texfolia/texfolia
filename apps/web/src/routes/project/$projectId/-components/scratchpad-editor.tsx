import { IconDots, IconEye } from "@tabler/icons-react";
import { Button } from "@texfolia/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@texfolia/ui/components/dropdown-menu";
import Mention from "@tiptap/extension-mention";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { PluginKey } from "@tiptap/pm/state";
import { EditorContent } from "@tiptap/react";
import type { IDockviewPanelProps } from "dockview-react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { markdownEditorExtensions } from "#/components/rich-text/extensions";
import type { SourceEditing } from "#/components/rich-text/source-views";
import {
  createSuggestionStore,
  type SuggestionItem,
  SuggestionList,
  suggestionRender,
  useSuggestionAria,
} from "#/components/rich-text/suggestions";
import { useSourceEditor } from "#/components/rich-text/use-source-editor";
import type { CollaborativeFile } from "#/lib/collaboration/file";
import { scratchpadId } from "#/lib/collaboration/protocol";
import { createStore, type Store } from "#/lib/external-store";
import { resolveScratchpadMentions } from "#/lib/mentions/mentions.functions";
import {
  extractMentionedUserIds,
  type MentionCandidate,
  mentionLabel,
  type ResolvedMention,
} from "#/lib/mentions/tokens";
import { SourceDecorations } from "#/lib/rich-text/decorations";
import { markdownFormat } from "#/lib/rich-text/formats";
import { bindingLabel, isMac } from "#/lib/shortcuts/shortcuts";
import { downloadFile } from "#/lib/storage/browser";
import { fuzzyFilter } from "#/lib/workspace/fuzzy";
import { useAppShortcut, useShortcuts } from "#/providers/shortcuts-provider";
import {
  useWorkspace,
  useWorkspaceActions,
} from "#/providers/workspace-provider";
import { scratchpadTitle } from "#/routes/project/$projectId/-hooks/use-dock-panels";

import { PanelAction, PanelActions, PanelHeader } from "./panel-header";

const emptySubscribe = () => () => {};
const noStatus = () => undefined;
const maxPeople = 8;
// The scratchpad has no review comments.
const noComments = { ranges: [] };

/** A person mentioned in the notes: `@[Name](mention:<userId>)`. */
function mentionExtension({
  people,
  resolved,
  store,
}: {
  people: () => readonly MentionCandidate[];
  resolved: Store<ReadonlyMap<string, ResolvedMention>>;
  store: ReturnType<typeof createSuggestionStore>;
}) {
  const pluginKey = new PluginKey("scratchpadMention");
  return Mention.extend({
    addAttributes: () => ({
      id: { default: "", rendered: false },
      label: { default: "User", rendered: false },
    }),
    renderText: ({ node }) => `@${String(node.attrs.label)}`,
    addNodeView:
      () =>
      ({ node }) => {
        const dom = document.createElement("span");
        dom.className = "rt-mention";
        let current: ProseMirrorNode = node;
        const render = () => {
          const person = resolved.get().get(String(current.attrs.id));
          const status = person?.status ?? "active";
          dom.dataset.status = status;
          dom.dataset.mentionId = String(current.attrs.id);
          dom.textContent = `@${person?.name ?? String(current.attrs.label)}`;
          dom.title =
            status === "former"
              ? "No longer has access to this project"
              : status === "deleted"
                ? "Account deleted"
                : "";
        };
        render();
        const stop = resolved.subscribe(render);
        return {
          dom,
          update: (next) => {
            if (next.type !== current.type) return false;
            current = next;
            render();
            return true;
          },
          destroy: stop,
        };
      },
  }).configure({
    suggestion: {
      char: "@",
      pluginKey,
      items: ({ query }) =>
        fuzzyFilter(query, people(), (person) => person.name)
          .slice(0, maxPeople)
          .map(({ item }) => ({ id: item.id, label: item.name })),
      command: ({ editor, range, props }) => {
        const item = props as SuggestionItem;
        editor
          .chain()
          .focus()
          .insertContentAt(range, [
            {
              type: "mention",
              attrs: { id: item.id, label: mentionLabel(item.label) },
            },
            { type: "text", text: " " },
          ])
          .run();
      },
      render: suggestionRender(store, pluginKey),
    },
  });
}

/** The project's shared Markdown notes, which are not a project file. */
export function ScratchpadEditor({ api }: IDockviewPanelProps) {
  const { projectId, openMarkdownPreview, holdDocument } =
    useWorkspaceActions();
  const { scratchpad, mentionCandidates } = useWorkspace(
    ({ scratchpad, mentionCandidates }) => ({ scratchpad, mentionCandidates }),
  );
  const status = useSyncExternalStore(
    scratchpad?.subscribe ?? emptySubscribe,
    scratchpad?.getStatus ?? noStatus,
  );
  const openPreview = useCallback(
    () => openMarkdownPreview(scratchpadId),
    [openMarkdownPreview],
  );
  useEffect(() => holdDocument(scratchpadId), [holdDocument]);
  // Hidden tabs unmount their editor; dockview keeps the panel itself mounted.
  const subscribeVisibility = useCallback(
    (notify: () => void) => {
      const subscription = api.onDidVisibilityChange(notify);
      return () => subscription.dispose();
    },
    [api],
  );
  const visible = useSyncExternalStore(
    subscribeVisibility,
    () => api.isVisible,
  );

  const [historicalMentions, setHistoricalMentions] = useState<
    Record<string, ResolvedMention>
  >({});
  const resolvedMap = useMemo(() => {
    const map = new Map<string, ResolvedMention>();
    for (const [id, item] of Object.entries(historicalMentions))
      map.set(id, item);
    for (const person of mentionCandidates)
      map.set(person.id, {
        id: person.id,
        name: person.name,
        image: person.image,
        status: "active",
      });
    return map;
  }, [mentionCandidates, historicalMentions]);

  // Resolve any mention IDs in the scratchpad that are no longer active project
  // members so they render as "Former collaborator" or "Deleted user" chips.
  useEffect(() => {
    if (!scratchpad || !status?.ready) return;
    const text = scratchpad.text.toString();
    const activeIds = new Set(mentionCandidates.map((person) => person.id));
    const unresolved = extractMentionedUserIds(text).filter(
      (id) => !activeIds.has(id) && !(id in historicalMentions),
    );
    if (!unresolved.length) return;
    let live = true;
    void resolveScratchpadMentions({
      data: { projectId, userIds: unresolved },
    })
      .then((result) => {
        if (live)
          setHistoricalMentions((current) => ({
            ...current,
            ...result.mentions,
          }));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [
    projectId,
    scratchpad,
    status?.ready,
    mentionCandidates,
    historicalMentions,
  ]);

  if (!scratchpad || !status?.ready)
    return (
      <p role="status" className="p-4 text-sm">
        {status?.error || "Connecting to collaboration…"}
      </p>
    );
  if (!visible) return null;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {(!status.connected || status.error) && (
        <p role="status" className="border-b px-3 py-2 text-xs">
          {status.error || "Offline. Edits will merge when reconnected."}
        </p>
      )}
      <ScratchpadNotes
        // The editor binds one document for its whole life.
        key={scratchpad.doc.clientID}
        file={scratchpad}
        // The server decides, because draft recovery only pauses source edits.
        readOnly={!status.canWrite}
        people={mentionCandidates}
        resolved={resolvedMap}
        focus={api.isActive}
        onOpenPreview={openPreview}
      />
    </div>
  );
}

function ScratchpadNotes({
  file,
  readOnly,
  people,
  resolved,
  focus,
  onOpenPreview,
}: {
  file: CollaborativeFile;
  readOnly: boolean;
  people: readonly MentionCandidate[];
  resolved: ReadonlyMap<string, ResolvedMention>;
  focus: boolean;
  onOpenPreview: () => void;
}) {
  const id = useId();
  const peopleRef = useRef(people);
  peopleRef.current = people;
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const [resolvedStore] = useState(() =>
    createStore<ReadonlyMap<string, ResolvedMention>>(resolved),
  );
  useEffect(() => resolvedStore.set(resolved), [resolvedStore, resolved]);
  const [suggestions] = useState(createSuggestionStore);
  const bindingRef =
    useRef<ReturnType<typeof useSourceEditor>["binding"]>(null);

  const extensions = useMemo(() => {
    const editing: SourceEditing = {
      readOnly: () => readOnlyRef.current,
      edit: (pos, node, raw) => {
        const binding = bindingRef.current;
        if (!binding) return;
        const range = binding.sourceRange(pos, pos + node.nodeSize);
        binding.editSource(range.from, range.to, raw);
      },
    };
    return [
      ...markdownEditorExtensions({
        editing,
        undoManager: file.undoManager,
        placeholder:
          "Shared Markdown notes for this project… Type @ to mention someone.",
        mention: mentionExtension({
          people: () => peopleRef.current,
          resolved: resolvedStore,
          store: suggestions,
        }),
      }),
      // Collaborators' cursors, shared with any other editor of the notes.
      SourceDecorations.configure({
        format: markdownFormat,
        doc: file.doc,
        text: file.text,
        awareness: file.awareness,
        binding: () => bindingRef.current,
        comments: () => noComments,
      }),
    ];
  }, [file, resolvedStore, suggestions]);

  const editorProps = useMemo(
    () => ({
      attributes: {
        class: "rich-text",
        "aria-label": "Scratchpad",
        "aria-multiline": "true",
        role: "textbox",
        spellcheck: "true",
      },
    }),
    [],
  );
  const { editor, binding } = useSourceEditor({
    file,
    format: markdownFormat,
    extensions,
    readOnly,
    editorProps,
  });
  bindingRef.current = binding;
  useSuggestionAria(editor, [{ store: suggestions, id: `${id}-people` }]);
  useEffect(() => {
    if (editor && focus) editor.commands.focus();
  }, [editor, focus]);

  const section = useRef<HTMLElement>(null);
  useAppShortcut("markdown", onOpenPreview, { target: section });
  const previewKeys = useShortcuts().markdown;
  const [mac] = useState(isMac);

  return (
    <section
      ref={section}
      aria-label="Scratchpad editor"
      className="bg-background flex h-full min-h-0 min-w-0 flex-col"
    >
      <PanelHeader title={scratchpadTitle}>
        <PanelActions label="Editor actions">
          <PanelAction
            label={
              previewKeys
                ? `Open Markdown preview (${bindingLabel(previewKeys, mac)})`
                : "Open Markdown preview"
            }
            onClick={onOpenPreview}
          >
            <IconEye />
          </PanelAction>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon-xs" />}
              aria-label="More editor actions"
              title="More editor actions"
            >
              <IconDots />
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem
                disabled={readOnly}
                onClick={() => file.undoManager.undo()}
              >
                Undo
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={readOnly}
                onClick={() => file.undoManager.redo()}
              >
                Redo
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  downloadFile(
                    new Blob([file.text.toString()], {
                      type: "text/markdown;charset=utf-8",
                    }),
                    "scratchpad.md",
                  )
                }
              >
                Download Markdown
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </PanelActions>
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-auto">
        <EditorContent
          editor={editor}
          className="mx-auto max-w-3xl px-6 py-6 sm:px-8"
        />
      </div>
      <SuggestionList
        store={suggestions}
        id={`${id}-people`}
        label="People"
        placement="caret"
      />
    </section>
  );
}
