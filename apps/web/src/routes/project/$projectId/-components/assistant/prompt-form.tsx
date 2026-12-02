import { Extension } from "@tiptap/core";
import { Placeholder } from "@tiptap/extensions";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { EditorContent, useEditor } from "@tiptap/react";
import Suggestion from "@tiptap/suggestion";
import {
  type ComponentProps,
  type RefObject,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  createSuggestionStore,
  type SuggestionItem,
  SuggestionList,
  suggestionRender,
  type SuggestionState,
  useSuggestionAria,
} from "#/components/rich-text/suggestions";
import { Button } from "#/components/ui/button";
import { InputGroupAddon } from "#/components/ui/input-group";
import { ModelSelector } from "#/components/ui/model-selector";
import { PromptInput } from "#/components/ui/prompt-input";
import {
  parsePrompt,
  promptExtensions,
  type ReferenceKind,
  referenceKind,
  serializePrompt,
} from "#/lib/ai/prompt-document";
import { skillFolderName } from "#/lib/ai/skills";
import type { Store } from "#/lib/external-store";
import { fuzzyFilter } from "#/lib/workspace/fuzzy";

const maxFiles = 8;

/** What the chat can do with the prompt. */
export type PromptHandle = {
  /** Focuses the prompt with the cursor at the end. */
  focusEnd: () => void;
};

/**
 * `@` names a project file and `/` an Agent Skill. Both insert a chip that
 * the message sends as the path, which the assistant reads with `read_file`.
 */
function referenceSuggestion({
  char,
  kind,
  items,
  store,
}: {
  char: string;
  kind: ReferenceKind;
  items: (query: string) => SuggestionItem[];
  store: Store<SuggestionState>;
}) {
  const pluginKey = new PluginKey(`prompt-${kind}`);
  return Extension.create({
    name: `${kind}Suggestion`,
    addProseMirrorPlugins() {
      return [
        Suggestion<SuggestionItem>({
          editor: this.editor,
          char,
          pluginKey,
          items: ({ query }) => items(query),
          command: ({ editor, range, props }) =>
            editor
              .chain()
              .focus()
              .insertContentAt(range, [
                { type: "reference", attrs: { path: props.id, kind } },
                { type: "text", text: " " },
              ])
              .run(),
          render: suggestionRender(store, pluginKey),
        }),
      ];
    },
  });
}

/** Sends on Enter, as the textarea did; Shift+Enter starts a new line. */
const SubmitOnEnter = Extension.create<{
  submit: () => void;
  suggesting: () => boolean;
}>({
  name: "submitOnEnter",
  addOptions: () => ({ submit: () => {}, suggesting: () => false }),
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        if (this.options.suggesting()) return false;
        this.options.submit();
        return true;
      },
      "Shift-Enter": ({ editor }) => editor.commands.splitBlock(),
    };
  },
});

/** Keeps a message within its length limit. */
const MaxLength = Extension.create<{ max: number }>({
  name: "maxLength",
  addOptions: () => ({ max: Infinity }),
  addProseMirrorPlugins() {
    const max = this.options.max;
    return [
      new Plugin({
        filterTransaction: (tr) =>
          !tr.docChanged || serializePrompt(tr.doc).length <= max,
      }),
    ];
  },
});

export function PromptForm({
  value,
  files,
  onValueChange,
  inputRef,
  maxLength,
  model,
  busy,
  disabled,
  onSend,
  onStop,
}: {
  value: string;
  files: readonly string[];
  onValueChange: (value: string) => void;
  inputRef: RefObject<PromptHandle | null>;
  maxLength: number;
  model: Omit<ComponentProps<typeof ModelSelector>, "disabled">;
  busy: boolean;
  disabled: boolean;
  onSend: (value: string) => void;
  onStop: () => void;
}) {
  const canSend = !busy && !disabled && !!value.trim();
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const filesRef = useRef(files);
  filesRef.current = files;
  const kindOf = useMemo(() => referenceKind(new Set(files)), [files]);
  const kindRef = useRef(kindOf);
  kindRef.current = kindOf;
  const [fileList] = useState(createSuggestionStore);
  const [skillList] = useState(createSuggestionStore);
  // The text the editor last reported, so outside changes can be told apart.
  const reported = useRef(value);
  const onChange = useRef(onValueChange);
  onChange.current = onValueChange;

  const extensions = useMemo(
    () => [
      ...promptExtensions,
      Placeholder.configure({
        placeholder:
          "Ask about this project… Type @ for a file or / for a skill",
      }),
      MaxLength.configure({ max: maxLength }),
      SubmitOnEnter.configure({
        submit: () => form.current?.requestSubmit(),
        suggesting: () => !!fileList.get() || !!skillList.get(),
      }),
      referenceSuggestion({
        char: "@",
        kind: "file",
        store: fileList,
        items: (query) =>
          fuzzyFilter(query, filesRef.current, (path) => path)
            .slice(0, maxFiles)
            .map(({ item }) => ({ id: item, label: item })),
      }),
      referenceSuggestion({
        char: "/",
        kind: "skill",
        store: skillList,
        items: (query) =>
          fuzzyFilter(
            query,
            filesRef.current.filter((path) => skillFolderName(path)),
            (path) => skillFolderName(path) ?? path,
          )
            .slice(0, maxFiles)
            .map(({ item }) => ({
              id: item,
              label: skillFolderName(item) ?? item,
              detail: item,
            })),
      }),
    ],
    [maxLength, fileList, skillList],
  );

  const editor = useEditor(
    {
      extensions,
      content: parsePrompt(value, kindOf).toJSON(),
      editable: !disabled,
      immediatelyRender: false,
      editorProps: {
        attributes: {
          class:
            "rich-text-prompt max-h-40 min-h-24 overflow-y-auto p-3 outline-none",
          role: "textbox",
          "aria-multiline": "true",
          "aria-label": "Message the assistant",
          "data-slot": "input-group-control",
        },
      },
      onUpdate: ({ editor }) => {
        const next = serializePrompt(editor.state.doc);
        reported.current = next;
        onChange.current(next);
      },
    },
    [extensions],
  );

  // Text set from outside: a suggestion, Fix with AI, or clearing on send.
  useEffect(() => {
    if (!editor || value === reported.current) return;
    reported.current = value;
    editor.commands.setContent(parsePrompt(value, kindRef.current).toJSON(), {
      emitUpdate: false,
    });
  }, [editor, value]);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (editor.isEditable === disabled) editor.setEditable(!disabled);
    // A textarea said so with `disabled`; a rich-text field needs ARIA.
    if (disabled) editor.view.dom.setAttribute("aria-disabled", "true");
    else editor.view.dom.removeAttribute("aria-disabled");
  }, [editor, disabled]);
  useImperativeHandle(
    inputRef,
    () => ({
      focusEnd: () => {
        if (!editor) return;
        editor.commands.focus("end");
        editor.view.dom.scrollTop = editor.view.dom.scrollHeight;
      },
    }),
    [editor],
  );
  useSuggestionAria(editor, [
    { store: fileList, id: `${id}-files` },
    { store: skillList, id: `${id}-skills` },
  ]);

  return (
    <form
      ref={form}
      className="relative"
      // The message as it will be sent.
      data-message={value}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) onSend(value);
      }}
    >
      <SuggestionList
        store={fileList}
        id={`${id}-files`}
        label="Project files"
        placement="above"
      />
      <SuggestionList
        store={skillList}
        id={`${id}-skills`}
        label="Skills"
        placement="above"
      />
      <PromptInput disabled={disabled}>
        <EditorContent editor={editor} className="w-full min-w-0" />
        <InputGroupAddon align="block-end" className="justify-between">
          <ModelSelector {...model} disabled={busy} />
          {busy ? (
            <Button type="button" size="sm" variant="ghost" onClick={onStop}>
              Stop
            </Button>
          ) : (
            <Button type="submit" size="sm" disabled={!canSend}>
              Send
            </Button>
          )}
        </InputGroupAddon>
      </PromptInput>
    </form>
  );
}
